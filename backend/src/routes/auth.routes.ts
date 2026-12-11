import { randomBytes } from "node:crypto";
import { Router } from "express";
import { OAuth2Client } from "google-auth-library";
import { env, googleRedirectUri, isGoogleConfigured } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { clearSessionCookie, requireAuth, setSessionCookie } from "../middleware/auth.js";
import { HttpError } from "../utils/http-error.js";

/**
 * Google OAuth 2.0 "authorization code" flow:
 *  1. GET /api/auth/google            -> redirect the browser to Google's consent screen
 *  2. Google redirects back to         /api/auth/google/callback?code=...&state=...
 *  3. We exchange the code for tokens (server-to-server, uses the client SECRET),
 *     verify the ID token's signature, upsert the user, and set our session cookie.
 * `state` is a random value we also store in a cookie: it proves the callback belongs to a
 * login WE started (protects against login CSRF).
 */
export const authRouter = Router();

const STATE_COOKIE = "rib_oauth_state";

function googleClient() {
  return new OAuth2Client({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: googleRedirectUri,
  });
}

authRouter.get("/google", (_req, res) => {
  if (!isGoogleConfigured) throw new HttpError(503, "Google login is not configured on the server");
  const state = randomBytes(16).toString("hex");
  res.cookie(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    maxAge: 10 * 60 * 1000,
  });
  const url = googleClient().generateAuthUrl({
    scope: ["openid", "email", "profile"],
    state,
    prompt: "select_account",
  });
  res.redirect(url);
});

authRouter.get("/google/callback", async (req, res) => {
  const fail = (reason: string) =>
    res.redirect(`${env.FRONTEND_URL}/login?error=${encodeURIComponent(reason)}`);

  const { code, state, error } = req.query as Record<string, string | undefined>;
  const expectedState = req.cookies?.[STATE_COOKIE] as string | undefined;
  res.clearCookie(STATE_COOKIE);

  if (error) return fail(error);
  if (!code || !state || !expectedState || state !== expectedState) return fail("invalid_state");

  try {
    const client = googleClient();
    const { tokens } = await client.getToken(code);
    if (!tokens.id_token) return fail("missing_id_token");

    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email || !payload.email_verified) return fail("email_not_verified");

    // The ID token usually carries name + picture. If it does not, ask Google's
    // userinfo endpoint with the access token we just received.
    let { name, picture } = payload;
    if ((!picture || !name) && tokens.access_token) {
      try {
        const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
          headers: { Authorization: `Bearer ${tokens.access_token}` },
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          const info = (await res.json()) as { name?: string; picture?: string };
          name ??= info.name;
          picture ??= info.picture;
        }
      } catch (err) {
        console.warn("[auth] could not load Google profile:", (err as Error).message);
      }
    }

    const profile = {
      email: payload.email,
      name: name ?? payload.email,
      avatarUrl: picture ?? null,
    };
    const user = await prisma.user.upsert({
      where: { googleId: payload.sub },
      create: { googleId: payload.sub, ...profile },
      update: profile,
    });

    setSessionCookie(res, user.id);
    res.redirect(env.FRONTEND_URL);
  } catch (err) {
    console.error("[auth] Google callback failed:", (err as Error).message);
    fail("google_login_failed");
  }
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.userId! },
    select: { id: true, email: true, name: true, avatarUrl: true },
  });
  if (!user) {
    clearSessionCookie(res);
    throw new HttpError(401, "User no longer exists");
  }
  res.json({ user });
});

authRouter.post("/logout", (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

/** Lets the login page know whether to enable the Google button. */
authRouter.get("/config", (_req, res) => {
  res.json({ googleConfigured: isGoogleConfigured });
});
