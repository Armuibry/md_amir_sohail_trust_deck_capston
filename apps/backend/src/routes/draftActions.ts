import { Router } from "express";
import { approveDraft, editDraft, rejectDraft, sendDraft } from "../services/draftService.js";
import { ApiError } from "../middleware/errorHandler.js";

export const draftActionsRouter = Router();

draftActionsRouter.post("/:draftId/approve", (req, res, next) => {
  try {
    const { reviewer_id, reason } = req.body ?? {};
    if (!reviewer_id) throw new ApiError(400, "validation_error", "reviewer_id is required");
    res.json(approveDraft(req.params.draftId, reviewer_id, reason));
  } catch (err) {
    next(err);
  }
});

draftActionsRouter.post("/:draftId/reject", (req, res, next) => {
  try {
    const { reviewer_id, reason } = req.body ?? {};
    if (!reviewer_id) throw new ApiError(400, "validation_error", "reviewer_id is required");
    res.json(rejectDraft(req.params.draftId, reviewer_id, reason));
  } catch (err) {
    next(err);
  }
});

draftActionsRouter.post("/:draftId/edit", (req, res, next) => {
  try {
    const { body } = req.body ?? {};
    if (!body || typeof body !== "string") throw new ApiError(400, "validation_error", "body (string) is required");
    res.json(editDraft(req.params.draftId, body));
  } catch (err) {
    next(err);
  }
});

draftActionsRouter.post("/:draftId/send", (req, res, next) => {
  try {
    res.json(sendDraft(req.params.draftId));
  } catch (err) {
    next(err);
  }
});
