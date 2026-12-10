import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { enqueueEmails } from "../queues/email.queue.js";
import { indexEmails } from "./search.service.js";
import { HttpError } from "../utils/http-error.js";

export const createCampaignSchema = z.object({
  senderId: z.string().uuid(),
  subject: z.string().trim().min(1, "Subject is required").max(300),
  body: z.string().trim().min(1, "Body is required").max(50_000),
  recipients: z.array(z.string().trim().toLowerCase().pipe(z.email())).min(1).max(10_000),
  startAt: z.coerce.date(),
  delaySeconds: z.coerce.number().int().min(0).max(3600),
  hourlyLimit: z.coerce.number().int().min(1),
});

export type CreateCampaignInput = z.infer<typeof createCampaignSchema>;

/**
 * Schedules a campaign: one Email row + one delayed BullMQ job per recipient.
 *
 * Order of operations (this is what keeps DB and queue consistent):
 *   1. Write the campaign and ALL email rows in ONE database transaction (all or nothing).
 *   2. After the commit, add the delayed jobs (jobId = email id).
 * If the process crashes between 1 and 2, the rows are SCHEDULED but have no job.
 * The worker's startup reconciliation finds them and adds the missing jobs.
 * (This is a simple form of the "transactional outbox" pattern: the email table is the outbox.)
 */
export async function createCampaign(userId: string, input: CreateCampaignInput) {
  const sender = await prisma.sender.findUnique({ where: { id: input.senderId } });
  if (!sender) throw new HttpError(400, "Unknown sender");

  // Never schedule in the past: a start time a little behind "now" means "send now".
  const startAt = new Date(Math.max(input.startAt.getTime(), Date.now()));
  const recipients = [...new Set(input.recipients)]; // remove duplicate addresses
  const delayMs = input.delaySeconds * 1000;
  // The UI limit can lower the sender limit but never raise it above the configured maximum.
  const hourlyLimit = Math.min(input.hourlyLimit, env.MAX_EMAILS_PER_HOUR_PER_SENDER);

  const campaignId = randomUUID();
  const emails = recipients.map((toEmail, sequence) => ({
    id: randomUUID(),
    campaignId,
    userId,
    senderId: sender.id,
    toEmail,
    subject: input.subject,
    body: input.body,
    sequence,
    // Email N is planned N * delay after the start time.
    scheduledAt: new Date(startAt.getTime() + sequence * delayMs),
  }));

  await prisma.$transaction(
    async (tx) => {
      await tx.campaign.create({
        data: {
          id: campaignId,
          userId,
          senderId: sender.id,
          subject: input.subject,
          body: input.body,
          startAt,
          delayMs,
          hourlyLimit,
          totalEmails: emails.length,
        },
      });
      for (let i = 0; i < emails.length; i += 1000) {
        await tx.email.createMany({ data: emails.slice(i, i + 1000) });
      }
    },
    { timeout: 30_000 },
  );

  await enqueueEmails(emails);
  await indexEmails(emails.map((e) => ({ ...e, status: "SCHEDULED" as const, sentAt: null, senderEmail: sender.email })));

  return {
    id: campaignId,
    totalEmails: emails.length,
    duplicatesRemoved: input.recipients.length - recipients.length,
    startAt,
    delayMs,
    hourlyLimit,
    lastScheduledAt: emails[emails.length - 1]!.scheduledAt,
  };
}
