import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

/**
 * Sessions: after Google login we put a signed JWT ({ sub: userId }) in an httpOnly cookie.
 *  - httpOnly: JavaScript in the browser cannot read it (protects against XSS token theft)
 *  - sameSite=lax: not sent on cross-site POSTs (basic CSRF protection)
 *  - signed with SESSION_SECRET: users cannot forge or edit it
 */
export const SESSION_COOKIE = "rib_session";
const SESSION_DAYS = 7;

// Teach TypeScript that our middleware adds `userId` to every request.
declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

export function createSessionToken(userId: string): string {
  return jwt.sign({ sub: userId }, env.SESSION_SECRET, { expiresIn: `${SESSION_DAYS}d` });
}

export function setSessionCookie(res: Response, userId: string): void {
  res.cookie(SESSION_COOKIE, createSessionToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    path: "/",
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

function readUserId(req: Request): string | undefined {
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (!token) return undefined;
  try {
    const payload = jwt.verify(token, env.SESSION_SECRET);
    return typeof payload === "object" && typeof payload.sub === "string" ? payload.sub : undefined;
  } catch {
    return undefined; // expired or tampered
  }
}

/** For JSON APIs: 401 if not logged in. */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const userId = readUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  req.userId = userId;
  next();
}

/** For browser pages (Bull Board): redirect to the login page if not logged in. */
export function requireAuthPage(req: Request, res: Response, next: NextFunction): void {
  const userId = readUserId(req);
  if (!userId) {
    res.redirect(`${env.FRONTEND_URL}/login`);
    return;
  }
  req.userId = userId;
  next();
}
