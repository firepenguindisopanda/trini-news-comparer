import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";

const digest = (text: string) => crypto.createHash("sha256").update(text).digest();

/** Requires `Authorization: Bearer <ADMIN_KEY>`. With no ADMIN_KEY set, nobody gets in. */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const key = process.env.ADMIN_KEY;
  const given = req.headers.authorization ?? "";
  // Digests have equal length, so the comparison takes the same time for any guess.
  if (key && crypto.timingSafeEqual(digest(given), digest(`Bearer ${key}`))) return next();
  res.status(401).json({ error: "Unauthorized" });
}
