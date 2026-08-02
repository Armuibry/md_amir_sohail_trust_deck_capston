import { Router } from "express";
import { listFeedback, saveFeedback } from "../db/repository.js";
import { ApiError } from "../middleware/errorHandler.js";

export const feedbackRouter = Router();

feedbackRouter.post("/", (req, res, next) => {
  try {
    const { ticket_id, draft_id, rating, reason, corrected_response } = req.body ?? {};
    if (!ticket_id || typeof rating !== "number" || rating < 1 || rating > 5) {
      throw new ApiError(400, "validation_error", "ticket_id and rating (1-5) are required");
    }
    const feedback = saveFeedback({ ticket_id, draft_id: draft_id ?? null, rating, reason, corrected_response });
    res.status(201).json(feedback);
  } catch (err) {
    next(err);
  }
});

feedbackRouter.get("/", (req, res) => {
  const ticketId = typeof req.query.ticket_id === "string" ? req.query.ticket_id : undefined;
  res.json({ feedback: listFeedback(ticketId) });
});
