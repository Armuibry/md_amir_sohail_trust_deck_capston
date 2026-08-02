import { Router } from "express";
import { generateDraftReply } from "../services/draftService.js";

export const draftsRouter = Router();

draftsRouter.post("/:ticketId/draft-reply", async (req, res, next) => {
  try {
    const outcome = await generateDraftReply(req.params.ticketId);
    res.json({
      draft_id: outcome.draft_id,
      ticket_id: outcome.ticket_id,
      status: outcome.status,
      body: outcome.body,
      citations: outcome.citations,
      recommended_actions: outcome.recommended_actions,
      run_id: outcome.run_id
    });
  } catch (err) {
    next(err);
  }
});
