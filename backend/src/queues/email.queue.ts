import { Queue } from "bullmq";
import { createRedisConnection } from "../lib/redis.js";
import { env } from "../config/env.js";

export const EMAIL_QUEUE_NAME = "email-send";

/** What we put inside each BullMQ job. Only the id: the database row is the source of truth. */
export interface EmailJobData {
  emailId: string;
  /** Set when the hourly limit moved this job into a future hour window (see rate-limiter.ts). */
  reservedWindow?: number;
}

export const emailQueue = new Queue<EmailJobData>(EMAIL_QUEUE_NAME, {
  connection: createRedisConnection(),
  defaultJobOptions: {
    attempts: env.EMAIL_MAX_ATTEMPTS, // retry SMTP failures...
    backoff: { type: "exponential", delay: 5000 }, // ...after 5s, 10s, 20s...
    removeOnComplete: { age: 24 * 3600, count: 5000 }, // keep finished jobs for the dashboard for 1 day
    removeOnFail: { age: 7 * 24 * 3600 },
  },
});

export interface EnqueueItem {
  id: string;
  scheduledAt: Date;
}

/**
 * Adds one delayed job per email.
 * jobId = email id  =>  adding the same email twice is a no-op while the job exists (no duplicate jobs).
 * Uses addBulk in chunks so 1000+ emails are added in a few round-trips.
 */
export async function enqueueEmails(items: EnqueueItem[]): Promise<void> {
  const CHUNK = 500;
  for (let i = 0; i < items.length; i += CHUNK) {
    const chunk = items.slice(i, i + CHUNK);
    const now = Date.now();
    await emailQueue.addBulk(
      chunk.map((item) => ({
        name: "send-email",
        data: { emailId: item.id },
        opts: {
          jobId: item.id,
          delay: Math.max(0, item.scheduledAt.getTime() - now),
        },
      })),
    );
  }
}
