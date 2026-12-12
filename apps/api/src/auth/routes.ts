import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { prisma } from "../db.js";
import { badRequest, unauthorized } from "../errors.js";
import { COOKIE, cookieOptions, requireAuth, signSession } from "./middleware.js";

const credentials = z.object({
  email: z.string().email().max(254).transform((e) => e.trim().toLowerCase()),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true });

export const authRouter = Router();

authRouter.post("/signup", authLimiter, async (req, res, next) => {
  try {
    const { email, password } = credentials.parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) throw badRequest("An account with that email already exists");
    const user = await prisma.user.create({
      data: { email, passwordHash: await bcrypt.hash(password, 12) },
    });
    res.cookie(COOKIE, signSession(user.id), cookieOptions());
    res.status(201).json({ id: user.id, email: user.email });
  } catch (e) {
    next(e);
  }
});

authRouter.post("/login", authLimiter, async (req, res, next) => {
  try {
    const { email, password } = credentials.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    // Same error for unknown email and wrong password so emails can't be enumerated.
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw unauthorized("Incorrect email or password");
    }
    res.cookie(COOKIE, signSession(user.id), cookieOptions());
    res.json({ id: user.id, email: user.email });
  } catch (e) {
    next(e);
  }
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE, { path: "/" });
  res.status(204).end();
});

authRouter.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) throw unauthorized();
    res.json({ id: user.id, email: user.email });
  } catch (e) {
    next(e);
  }
});
