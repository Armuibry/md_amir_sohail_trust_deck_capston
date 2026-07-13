import { Router } from "express";
import { getEvalRun, startEvalRunAsync } from "../services/evalRunner.js";
import { ApiError } from "../middleware/errorHandler.js";

export const evalsRouter = Router();

evalsRouter.post("/", (_req, res) => {
  const { eval_run_id, status } = startEvalRunAsync();
  res.status(202).json({ eval_run_id, status });
});

evalsRouter.get("/:evalRunId", (req, res) => {
  const report = getEvalRun(req.params.evalRunId);
  if (!report) throw new ApiError(404, "not_found", `Eval run ${req.params.evalRunId} not found`);
  res.json(report);
});
