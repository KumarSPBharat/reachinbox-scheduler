import express from "express";
import cookieParser from "cookie-parser";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import { emailQueue } from "./queues/email.queue.js";
import { authRouter } from "./routes/auth.routes.js";
import { slackRouter } from "./routes/slack.routes.js";
import { apiRouter } from "./routes/api.routes.js";
import { requireAuthPage } from "./middleware/auth.js";
import { errorHandler } from "./middleware/error-handler.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" })); // 10k recipients fit comfortably
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/integrations/slack", slackRouter);
  app.use("/api", apiRouter);

  // Live BullMQ dashboard (Bull Board), only for logged-in users.
  const boardAdapter = new ExpressAdapter();
  boardAdapter.setBasePath("/admin/queues");
  createBullBoard({ queues: [new BullMQAdapter(emailQueue)], serverAdapter: boardAdapter });
  app.use("/admin/queues", requireAuthPage, boardAdapter.getRouter());

  app.use(errorHandler);
  return app;
}
