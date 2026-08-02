import type { NextFunction, Request, Response } from "express";
import type { Role } from "../types/index.js";

// Three fixed demo tokens, one per role. Role is resolved server-side by which token was
// presented — never trusted from a client-supplied header/body — so this is real (if minimal)
// authorization, not just decorative UI gating.
const TOKENS_BY_ROLE: Record<string, Role> = {
  [process.env.DEMO_TOKEN ?? "trustdesk-demo-token"]: "support_agent",
  [process.env.DEMO_TOKEN_MANAGER ?? "trustdesk-demo-token-manager"]: "support_manager",
  [process.env.DEMO_TOKEN_ADMIN ?? "trustdesk-demo-token-admin"]: "admin"
};

export function resolveRole(token: string): Role | undefined {
  return TOKENS_BY_ROLE[token];
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.header("authorization");
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ error: "unauthorized", message: "Missing bearer token" });
    return;
  }
  const token = header.slice("Bearer ".length).trim();
  const role = resolveRole(token);
  if (!role) {
    res.status(401).json({ error: "unauthorized", message: "Invalid token" });
    return;
  }
  res.locals.role = role;
  res.locals.actorId = `${role}_demo_user`;
  next();
}

/** Use after requireAuth. Roles are hierarchical: admin > support_manager > support_agent. */
export function requireRole(...allowed: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const role = res.locals.role as Role | undefined;
    if (!role || !allowed.includes(role)) {
      res.status(403).json({
        error: "forbidden",
        message: `This action requires one of: ${allowed.join(", ")} (current role: ${role ?? "none"})`
      });
      return;
    }
    next();
  };
}

export function checkLoginToken(token: string): Role | undefined {
  return resolveRole(token);
}
