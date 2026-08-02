import { Router } from "express";
import { approveToolAction, executeToolAction, getToolAction, listToolActions, requestToolAction } from "../services/toolActionService.js";
import { getToolCatalog } from "../services/toolCatalog.js";
import { ApiError } from "../middleware/errorHandler.js";
import { requireRole } from "../middleware/auth.js";

export const toolActionsRouter = Router();

toolActionsRouter.get("/catalog", (_req, res) => {
  res.json({ tools: getToolCatalog() });
});

toolActionsRouter.get("/", (req, res) => {
  const ticketId = typeof req.query.ticket_id === "string" ? req.query.ticket_id : undefined;
  res.json({ actions: listToolActions(ticketId) });
});

toolActionsRouter.post("/", (req, res, next) => {
  try {
    const { ticket_id, tool_name, payload } = req.body ?? {};
    if (!ticket_id || !tool_name || !payload) {
      throw new ApiError(400, "validation_error", "ticket_id, tool_name, and payload are required");
    }
    const action = requestToolAction({ ticket_id, tool_name, payload });
    res.status(201).json(action);
  } catch (err) {
    next(err);
  }
});

toolActionsRouter.get("/:actionId", (req, res) => {
  const action = getToolAction(req.params.actionId);
  if (!action) throw new ApiError(404, "not_found", `Tool action ${req.params.actionId} not found`);
  res.json(action);
});

toolActionsRouter.post("/:actionId/approve", requireRole("support_manager", "admin"), (req, res, next) => {
  try {
    const { reviewer_id, decision, reason } = req.body ?? {};
    if (!reviewer_id || !["approved", "rejected"].includes(decision)) {
      throw new ApiError(400, "validation_error", 'reviewer_id and decision ("approved" | "rejected") are required');
    }
    const action = approveToolAction(req.params.actionId, reviewer_id, decision, reason);
    res.json(action);
  } catch (err) {
    next(err);
  }
});

// No role gate here: the state machine is the real gate — an approval-required action can only
// reach "approved" status via the manager/admin-only /approve route above, so any authenticated
// role can carry out execution of an already-authorized (or never-approval-required) action.
toolActionsRouter.post("/:actionId/execute", (req, res, next) => {
  try {
    const action = executeToolAction(req.params.actionId);
    res.json(action);
  } catch (err) {
    next(err);
  }
});
