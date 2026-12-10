import { DelayedError, type Job } from "bullmq";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import type { EmailJobData } from "../queues/email.queue.js";
import { currentWindow, reserveHourlySlot } from "../services/rate-limiter.service.js";
import { sendEmail } from "../services/mailer.service.js";
import { notifyRateLimitHit } from "../services/slack.service.js";
import { syncEmail } from "../services/search.service.js";

export type ProcessResult = "sent" | "skipped";

/**
 * Processes ONE email job. Steps:
 *   1. Load the email. Already SENT/FAILED -> do nothing (idempotency guard #1).
 *   2. Hourly limit: get a ticket for this hour, or move the job to a future hour (not failed, not dropped).
 *   3. Claim: atomically switch SCHEDULED -> SENDING in Postgres. Only one worker can win (guard #2).
 *   4. Send through SMTP, then mark SENT (or put back to SCHEDULED for a retry / FAILED after the last attempt).
 */
export async function processEmailJob(job: Job<EmailJobData>, token?: string): Promise<ProcessResult> {
  const { emailId } = job.data;

  // ---- 1. Load + idempotency guard ---------------------------------------------------------
  const email = await prisma.email.findUnique({
    where: { id: emailId },
    include: { sender: true, campaign: { select: { hourlyLimit: true } } },
  });
  if (!email) return "skipped"; // deleted
  if (email.status === "SENT" || email.status === "FAILED") return "skipped"; // already done

  if (email.status === "SENDING") {
    // A previous attempt died in the middle of the SMTP call (BullMQ "stalled" job).
    // We cannot know if the email went out, so we do NOT resend (at-most-once).
    await prisma.email.updateMany({
      where: { id: emailId, status: "SENDING" },
      data: {
        status: "FAILED",
        lastError:
          "Delivery state unknown: the worker stopped during the SMTP call. Not retried to avoid sending a duplicate.",
      },
    });
    await syncEmail(emailId);
    return "skipped";
  }

  // ---- 2. Hourly rate limit (per sender, Redis-backed, safe across workers) ------------------
  const now = Date.now();
  const hasTicketForThisHour = job.data.reservedWindow === currentWindow(now);
  if (!hasTicketForThisHour) {
    const limit = Math.min(email.campaign.hourlyLimit, env.MAX_EMAILS_PER_HOUR_PER_SENDER);
    const reservation = await reserveHourlySlot(email.senderId, limit, now);

    if (reservation.runAt > now) {
      // This hour is full for this sender. Keep the job, just move it to its ticket time.
      const runAt = new Date(reservation.runAt);
      await job.updateData({ ...job.data, reservedWindow: reservation.window });
      await prisma.email.update({ where: { id: emailId }, data: { scheduledAt: runAt } });
      await syncEmail(emailId);
      // Slack problems must never break scheduling.
      await notifyRateLimitHit({
        userId: email.userId,
        senderId: email.senderId,
        senderEmail: email.sender.email,
        limit,
        window: currentWindow(now),
        nextRunAt: runAt,
      }).catch((err) => console.warn("[worker] Slack alert failed:", (err as Error).message));
      console.log(`[worker] ${emailId} rate-limited; rescheduled to ${runAt.toISOString()}`);

      await job.moveToDelayed(reservation.runAt, token);
      // Tells BullMQ: "I moved this job myself, it is not finished and not failed".
      throw new DelayedError();
    }
  }

  // ---- 3. Claim (atomic compare-and-set in Postgres) -----------------------------------------
  // UPDATE ... WHERE id = ? AND status = 'SCHEDULED'  -> affects 1 row for exactly one worker.
  const claim = await prisma.email.updateMany({
    where: { id: emailId, status: "SCHEDULED" },
    data: { status: "SENDING", claimedAt: new Date(), attempts: { increment: 1 } },
  });
  if (claim.count === 0) return "skipped"; // someone else claimed it

  // ---- 4. Send -------------------------------------------------------------------------------
  try {
    const result = await sendEmail({
      emailId,
      sender: email.sender,
      to: email.toEmail,
      subject: email.subject,
      body: email.body,
    });
    await prisma.email.update({
      where: { id: emailId },
      data: {
        status: "SENT",
        sentAt: new Date(),
        messageId: result.messageId,
        previewUrl: result.previewUrl,
        lastError: null,
      },
    });
    console.log(`[worker] sent ${emailId} -> ${email.toEmail}${result.previewUrl ? ` (${result.previewUrl})` : ""}`);
    return "sent";
  } catch (err) {
    const maxAttempts = job.opts.attempts ?? 1;
    const isLastAttempt = job.attemptsMade + 1 >= maxAttempts;
    // SMTP rejected/failed: the email was NOT accepted, so it is safe to try again.
    await prisma.email.update({
      where: { id: emailId },
      data: {
        status: isLastAttempt ? "FAILED" : "SCHEDULED",
        lastError: (err as Error).message.slice(0, 1000),
      },
    });
    console.warn(
      `[worker] send failed for ${emailId} (attempt ${job.attemptsMade + 1}/${maxAttempts}): ${(err as Error).message}`,
    );
    throw err; // BullMQ retries with exponential backoff, or marks the job failed
  } finally {
    await syncEmail(emailId);
  }
}
