import { Router } from "express";
import { getTrace } from "../db/repository.js";
import { ApiError } from "../middleware/errorHandler.js";

export const tracesRouter = Router();

tracesRouter.get("/:runId", (req, res) => {
  const trace = getTrace(req.params.runId);
  if (!trace) throw new ApiError(404, "not_found", `Trace ${req.params.runId} not found`);
  res.json(trace);
});
