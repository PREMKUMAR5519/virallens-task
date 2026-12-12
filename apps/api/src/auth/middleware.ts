import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { unauthorized } from "../errors.js";

export const COOKIE = "docchat_session";

declare global {
  namespace Express {
    interface Request {
      userId: string;
    }
  }
}

export function signSession(userId: string): string {
  return jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: "7d" });
}

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.isProd,
    maxAge: 7 * 24 * 3600 * 1000,
    path: "/",
  };
}

/** Every protected route goes through here; req.userId is the only tenant key used downstream. */
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next(unauthorized());
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string };
    req.userId = payload.sub;
    next();
  } catch {
    next(unauthorized("Session expired, please sign in again"));
  }
}
