import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { createCampaign, createCampaignSchema } from "../services/campaign.service.js";
import { getEmail, getEmailCounts, listEmails } from "../services/email.service.js";
import { listSenders } from "../services/sender.service.js";
import { reindexAll } from "../services/search.service.js";
import { env } from "../config/env.js";

/** Authenticated JSON API used by the dashboard. */
export const apiRouter = Router();
apiRouter.use(requireAuth);

apiRouter.get("/senders", async (_req, res) => {
  res.json({ senders: await listSenders() });
});

apiRouter.get("/config", (_req, res) => {
  res.json({
    maxEmailsPerHourPerSender: env.MAX_EMAILS_PER_HOUR_PER_SENDER,
    minDelayBetweenSendsMs: env.MIN_DELAY_BETWEEN_SENDS_MS,
  });
});

// Schedule a campaign (the "Compose -> Send later" action).
apiRouter.post("/campaigns", async (req, res) => {
  const input = createCampaignSchema.parse(req.body);
  const campaign = await createCampaign(req.userId!, input);
  res.status(201).json({ campaign });
});

const listQuerySchema = z.object({
  tab: z.enum(["scheduled", "sent"]).default("scheduled"),
  q: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

apiRouter.get("/emails", async (req, res) => {
  const { tab, q, limit } = listQuerySchema.parse(req.query);
  res.json(await listEmails({ userId: req.userId!, tab, query: q || undefined, limit }));
});

apiRouter.get("/emails/counts", async (req, res) => {
  res.json(await getEmailCounts(req.userId!));
});

apiRouter.get("/emails/:id", async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  res.json({ email: await getEmail(req.userId!, id) });
});

// Rebuild this user's Elasticsearch documents from Postgres.
apiRouter.post("/search/reindex", async (req, res) => {
  res.json({ reindexed: await reindexAll(req.userId!) });
});
