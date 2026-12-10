import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";
import { decrypt, encrypt } from "../lib/crypto.js";
import { env, slackRedirectUri } from "../config/env.js";
import { HttpError } from "../utils/http-error.js";

/**
 * Slack integration using OAuth v2 with the `incoming-webhook` scope:
 * during "Add to Slack" the user picks a channel, Slack gives us a webhook URL for it,
 * and we POST messages to that URL. The URL is a secret, so we store it encrypted.
 */

export function buildSlackAuthorizeUrl(state: string): string {
  const url = new URL("https://slack.com/oauth/v2/authorize");
  url.searchParams.set("client_id", env.SLACK_CLIENT_ID ?? "");
  url.searchParams.set("scope", "incoming-webhook");
  url.searchParams.set("redirect_uri", slackRedirectUri);
  url.searchParams.set("state", state);
  return url.toString();
}

interface SlackOAuthResponse {
  ok: boolean;
  error?: string;
  team?: { id: string; name: string };
  incoming_webhook?: { channel: string; channel_id: string; url: string };
}

/** Exchanges the OAuth `code` for a webhook and saves it for the user. */
export async function completeSlackOAuth(userId: string, code: string) {
  const res = await fetch("https://slack.com/api/oauth.v2.access", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.SLACK_CLIENT_ID ?? "",
      client_secret: env.SLACK_CLIENT_SECRET ?? "",
      code,
      redirect_uri: slackRedirectUri,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json()) as SlackOAuthResponse;
  if (!data.ok || !data.incoming_webhook || !data.team) {
    throw new HttpError(400, `Slack OAuth failed: ${data.error ?? "missing webhook"}`);
  }

  const values = {
    teamId: data.team.id,
    teamName: data.team.name,
    channelName: data.incoming_webhook.channel,
    channelId: data.incoming_webhook.channel_id,
    webhookUrlEncrypted: encrypt(data.incoming_webhook.url),
  };
  const integration = await prisma.slackIntegration.upsert({
    where: { userId },
    create: { userId, ...values },
    update: values,
  });

  await postToSlack(userId, `:white_check_mark: ReachInbox connected. Rate-limit alerts will be posted in ${integration.channelName}.`);
  return integration;
}

/**
 * Sends a message to the user's Slack channel.
 * Returns false (never throws) when Slack is not connected or the call fails,
 * so email scheduling/sending is never blocked by Slack.
 * The integration is read from the database every time, so connecting Slack later
 * works immediately, without restarting or redeploying anything.
 */
export async function postToSlack(userId: string, text: string): Promise<boolean> {
  const integration = await prisma.slackIntegration.findUnique({ where: { userId } });
  if (!integration) {
    console.log(`[slack] user ${userId} has not connected Slack; skipping notification`);
    return false;
  }
  try {
    const res = await fetch(decrypt(integration.webhookUrlEncrypted), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(5_000), // never let Slack slow down email sending
    });
    if (res.ok) return true;

    const body = await res.text();
    console.warn(`[slack] webhook returned ${res.status}: ${body}`);
    // The app was removed / channel deleted: forget the dead webhook so the user can reconnect.
    if ([403, 404, 410].includes(res.status)) {
      await prisma.slackIntegration.delete({ where: { userId } }).catch(() => {});
    }
    return false;
  } catch (err) {
    console.warn("[slack] notification failed:", (err as Error).message);
    return false;
  }
}

/**
 * Called by the worker when a sender hits its hourly limit.
 * Sends at most ONE alert per (user, sender, hour window), even with many workers:
 * Redis SET NX succeeds for exactly one caller.
 */
export async function notifyRateLimitHit(params: {
  userId: string;
  senderEmail: string;
  senderId: string;
  limit: number;
  window: number;
  nextRunAt: Date;
}): Promise<void> {
  const key = `slack:ratelimit:${params.userId}:${params.senderId}:${params.window}`;
  const first = await redis.set(key, "1", "EX", 2 * 3600, "NX");
  if (first !== "OK") return;

  await postToSlack(
    params.userId,
    `:warning: *Hourly sending limit reached* for sender *${params.senderEmail}* ` +
      `(${params.limit} emails/hour). Remaining emails were NOT dropped: they are rescheduled ` +
      `into the next available hour window (next send at ${params.nextRunAt.toISOString()}).`,
  );
}
