/**
 * Worker process entry point:  npm run dev:worker
 * Run it in several terminals to get several workers; they coordinate through Redis + Postgres.
 */
import { Worker } from "bullmq";
import { env } from "./config/env.js";
import { createRedisConnection } from "./lib/redis.js";
import { prisma } from "./lib/prisma.js";
import { EMAIL_QUEUE_NAME, type EmailJobData } from "./queues/email.queue.js";
import { processEmailJob, type ProcessResult } from "./workers/email.processor.js";
import { reconcileOnStartup } from "./services/reconcile.service.js";
import { ensureEmailIndex } from "./services/search.service.js";

async function main() {
  await ensureEmailIndex();
  await reconcileOnStartup();

  const worker = new Worker<EmailJobData, ProcessResult>(EMAIL_QUEUE_NAME, processEmailJob, {
    connection: createRedisConnection(),
    // How many jobs THIS process handles at the same time.
    concurrency: env.WORKER_CONCURRENCY,
    // Minimum delay between email sends. BullMQ stores this limiter in Redis, so it is shared by
    // ALL worker processes: at most 1 job starts per MIN_DELAY_BETWEEN_SENDS_MS across the whole system.
    ...(env.MIN_DELAY_BETWEEN_SENDS_MS > 0
      ? { limiter: { max: 1, duration: env.MIN_DELAY_BETWEEN_SENDS_MS } }
      : {}),
  });

  worker.on("failed", (job, err) => {
    if (job) console.warn(`[worker] job ${job.id} failed: ${err.message}`);
  });
  worker.on("error", (err) => console.error("[worker] error:", err.message));

  console.log(
    `[worker] started: concurrency=${env.WORKER_CONCURRENCY}, ` +
      `min delay=${env.MIN_DELAY_BETWEEN_SENDS_MS}ms, limit=${env.MAX_EMAILS_PER_HOUR_PER_SENDER}/hour/sender`,
  );

  // Graceful shutdown: stop taking new jobs and wait for the active ones to finish.
  const shutdown = async (signal: string) => {
    console.log(`[worker] ${signal} received, finishing active jobs...`);
    await worker.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("[worker] fatal:", err);
  process.exit(1);
});
