import { randomBytes } from "node:crypto";
import { Router } from "express";
import jwt from "jsonwebtoken";
import { env, isSlackConfigured } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { buildSlackAuthorizeUrl, completeSlackOAuth, postToSlack } from "../services/slack.service.js";
import { HttpError } from "../utils/http-error.js";

/**
 * Slack OAuth. `state` is a short-lived SIGNED token containing the user id.
 * That way the callback knows which user connected Slack even when it arrives on a
 * different host (e.g. an https ngrok URL) where the session cookie is not sent.
 */
export const slackRouter = Router();

slackRouter.get("/", requireAuth, async (req, res) => {
  const integration = await prisma.slackIntegration.findUnique({
    where: { userId: req.userId! },
    select: { teamName: true, channelName: true, createdAt: true },
  });
  res.json({ configured: isSlackConfigured, connected: Boolean(integration), integration });
});

slackRouter.get("/connect", requireAuth, (req, res) => {
  if (!isSlackConfigured) throw new HttpError(503, "Slack is not configured on the server");
  const state = jwt.sign(
    { sub: req.userId, purpose: "slack-oauth", nonce: randomBytes(8).toString("hex") },
    env.SESSION_SECRET,
    { expiresIn: "10m" },
  );
  res.redirect(buildSlackAuthorizeUrl(state));
});

slackRouter.get("/callback", async (req, res) => {
  const done = (result: string) =>
    res.redirect(`${env.FRONTEND_URL}/?slack=${encodeURIComponent(result)}`);
  const { code, state, error } = req.query as Record<string, string | undefined>;
  if (error) return done(error); // e.g. user pressed "Cancel"
  if (!code || !state) return done("invalid_request");

  let userId: string;
  try {
    const payload = jwt.verify(state, env.SESSION_SECRET) as jwt.JwtPayload;
    if (payload.purpose !== "slack-oauth" || typeof payload.sub !== "string") throw new Error("bad state");
    userId = payload.sub;
  } catch {
    return done("invalid_state");
  }

  try {
    await completeSlackOAuth(userId, code);
    done("connected");
  } catch (err) {
    console.error("[slack] OAuth callback failed:", (err as Error).message);
    done("failed");
  }
});

slackRouter.post("/test", requireAuth, async (req, res) => {
  const ok = await postToSlack(req.userId!, ":wave: Test notification from ReachInbox Scheduler.");
  if (!ok) throw new HttpError(400, "Slack is not connected or the message failed");
  res.json({ ok: true });
});

slackRouter.delete("/", requireAuth, async (req, res) => {
  await prisma.slackIntegration.deleteMany({ where: { userId: req.userId! } });
  res.json({ ok: true });
});
