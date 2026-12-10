import { prisma } from "../lib/prisma.js";
import { emailQueue, enqueueEmails } from "../queues/email.queue.js";
import { syncEmail } from "./search.service.js";

/**
 * Runs once when a worker starts (NOT on a timer, NOT cron).
 * Makes Redis (jobs) agree with Postgres (truth) after any crash or restart:
 *
 *  1. SCHEDULED email with no job (crash between DB commit and enqueue, or Redis data loss)
 *     -> add the job again. Safe because jobId = email id.
 *  2. SCHEDULED email whose job already finished/failed (should not happen, but be safe)
 *     -> replace the job.
 *  3. SENDING email whose job is not active (a worker died in the middle of an SMTP call)
 *     -> we cannot know if the SMTP server accepted it. We mark it FAILED instead of re-sending:
 *        we prefer "at most once" over risking a duplicate email.
 */
export async function reconcileOnStartup(): Promise<void> {
  let requeued = 0;
  let cursor: string | undefined;

  for (;;) {
    const batch = await prisma.email.findMany({
      where: { status: "SCHEDULED" },
      select: { id: true, scheduledAt: true },
      orderBy: { id: "asc" },
      take: 500,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (batch.length === 0) break;
    cursor = batch[batch.length - 1]!.id;

    const missing: typeof batch = [];
    await Promise.all(
      batch.map(async (email) => {
        const job = await emailQueue.getJob(email.id);
        if (!job) {
          missing.push(email);
          return;
        }
        const state = await job.getState();
        if (state === "completed" || state === "failed") {
          await job.remove();
          missing.push(email);
        }
      }),
    );
    if (missing.length > 0) {
      await enqueueEmails(missing);
      requeued += missing.length;
    }
  }

  const sending = await prisma.email.findMany({
    where: { status: "SENDING" },
    select: { id: true },
  });
  let markedUnknown = 0;
  for (const email of sending) {
    const job = await emailQueue.getJob(email.id);
    const state = job ? await job.getState() : "missing";
    if (state === "active") continue; // another worker is sending it right now
    const updated = await prisma.email.updateMany({
      where: { id: email.id, status: "SENDING" },
      data: {
        status: "FAILED",
        lastError:
          "Delivery state unknown: the worker stopped during the SMTP call. Not retried to avoid sending a duplicate.",
      },
    });
    if (updated.count > 0) {
      markedUnknown++;
      await syncEmail(email.id);
    }
  }

  console.log(
    `[reconcile] re-queued ${requeued} scheduled email(s) without a job; ` +
      `marked ${markedUnknown} interrupted send(s) as failed`,
  );
}
