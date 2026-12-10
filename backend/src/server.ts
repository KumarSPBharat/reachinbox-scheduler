/** API process entry point:  npm run dev:api */
import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { ensureEmailIndex } from "./services/search.service.js";
import { prisma } from "./lib/prisma.js";
import { emailQueue } from "./queues/email.queue.js";

async function main() {
  await ensureEmailIndex();
  const server = createApp().listen(env.PORT, () => {
    console.log(`[api] listening on ${env.API_BASE_URL} (Bull Board: ${env.API_BASE_URL}/admin/queues)`);
  });

  const shutdown = async () => {
    server.close();
    await emailQueue.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((err) => {
  console.error("[api] fatal:", err);
  process.exit(1);
});
