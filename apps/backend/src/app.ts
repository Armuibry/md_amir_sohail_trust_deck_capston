import express from "express";
import cors from "cors";
import { requireAuth } from "./middleware/auth.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { authRouter } from "./routes/auth.js";
import { ticketsRouter } from "./routes/tickets.js";
import { documentsRouter } from "./routes/documents.js";
import { triageRouter } from "./routes/triage.js";
import { draftsRouter } from "./routes/drafts.js";
import { draftActionsRouter } from "./routes/draftActions.js";
import { toolActionsRouter } from "./routes/toolActions.js";
import { tracesRouter } from "./routes/traces.js";
import { evalsRouter } from "./routes/evals.js";
import { feedbackRouter } from "./routes/feedback.js";

/** Builds the Express app without starting a listener or touching the DB — used by index.ts and tests. */
export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.use("/auth", authRouter);

  app.use("/tickets", requireAuth, ticketsRouter);
  app.use("/tickets", requireAuth, triageRouter);
  app.use("/tickets", requireAuth, draftsRouter);
  app.use("/drafts", requireAuth, draftActionsRouter);
  app.use("/documents", requireAuth, documentsRouter);
  app.use("/tool-actions", requireAuth, toolActionsRouter);
  app.use("/traces", requireAuth, tracesRouter);
  app.use("/eval-runs", requireAuth, evalsRouter);
  app.use("/feedback", requireAuth, feedbackRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
