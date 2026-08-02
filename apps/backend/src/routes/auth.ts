import { Router } from "express";
import { checkLoginToken } from "../middleware/auth.js";

export const authRouter = Router();

authRouter.post("/login", (req, res) => {
  const { token } = req.body ?? {};
  const role = typeof token === "string" ? checkLoginToken(token) : undefined;
  if (!role) {
    res.status(401).json({ error: "unauthorized", message: "Invalid demo token" });
    return;
  }
  res.json({ token, role });
});
