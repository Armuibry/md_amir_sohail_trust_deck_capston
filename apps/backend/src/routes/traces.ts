import { Router } from "express";
import { getTrace, listTraces } from "../db/repository.js";
import { ApiError } from "../middleware/errorHandler.js";

export const tracesRouter = Router();

tracesRouter.get("/", (req, res) => {
  const limit = typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : 50;
  res.json({ traces: listTraces(Number.isFinite(limit) && limit > 0 ? limit : 50) });
});

tracesRouter.get("/:runId", (req, res) => {
  const trace = getTrace(req.params.runId);
  if (!trace) throw new ApiError(404, "not_found", `Trace ${req.params.runId} not found`);
  res.json(trace);
});
