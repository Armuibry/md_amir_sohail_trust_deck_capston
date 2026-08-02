import { Router } from "express";
import { runTriage } from "../services/triageService.js";

export const triageRouter = Router();

triageRouter.post("/:ticketId/triage", async (req, res, next) => {
  try {
    const { result, trace } = await runTriage(req.params.ticketId);
    res.json({
      ticket_id: req.params.ticketId,
      category: result.category,
      priority: result.priority,
      sentiment: result.sentiment,
      should_escalate: result.should_escalate,
      reason_summary: result.reason_summary,
      run_id: trace.run_id
    });
  } catch (err) {
    next(err);
  }
});
