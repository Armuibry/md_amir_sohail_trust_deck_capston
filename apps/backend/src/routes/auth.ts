import { Router } from "express";
import { checkLoginToken } from "../middleware/auth.js";

export const authRouter = Router();

authRouter.post("/login", (req, res) => {
  const { token } = req.body ?? {};
  if (typeof token !== "string" || !checkLoginToken(token)) {
    res.status(401).json({ error: "unauthorized", message: "Invalid demo token" });
    return;
  }
  res.json({ token, role: "support_agent" });
});
