import type { NextFunction, Request, Response } from "express";

const DEMO_TOKEN = process.env.DEMO_TOKEN ?? "trustdesk-demo-token";

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.header("authorization");
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ error: "unauthorized", message: "Missing bearer token" });
    return;
  }
  const token = header.slice("Bearer ".length).trim();
  if (token !== DEMO_TOKEN) {
    res.status(401).json({ error: "unauthorized", message: "Invalid token" });
    return;
  }
  next();
}

export function checkLoginToken(token: string): boolean {
  return token === DEMO_TOKEN;
}
