import { randomUUID } from "node:crypto";
import { Router } from "express";
import { createTicket, getCustomer, getOrder, listTickets, getTicketForAI } from "../db/repository.js";
import { ApiError } from "../middleware/errorHandler.js";

export const ticketsRouter = Router();

ticketsRouter.get("/", (_req, res) => {
  res.json({ tickets: listTickets() });
});

ticketsRouter.get("/:ticketId", (req, res) => {
  const ticket = getTicketForAI(req.params.ticketId);
  if (!ticket) throw new ApiError(404, "not_found", `Ticket ${req.params.ticketId} not found`);
  const customer = getCustomer(ticket.customer_id);
  const order = ticket.order_id ? getOrder(ticket.order_id) : undefined;
  res.json({ ticket, customer, order });
});

// Optional per docs/API_CONTRACT.md section 4 ("Creating new tickets is useful for demos, but
// Must Have can use the provided seed tickets"). created_at is always server-set to the current
// time — this is what lets a demo ticket actually exercise the return/warranty date-window logic
// against seed orders whose windows have already closed relative to "now".
ticketsRouter.post("/", (req, res, next) => {
  try {
    const { customer_id, order_id, channel, subject, body } = req.body ?? {};
    if (!customer_id || !channel || !subject || !body) {
      throw new ApiError(400, "validation_error", "customer_id, channel, subject, and body are required");
    }
    if (!getCustomer(customer_id)) {
      throw new ApiError(400, "validation_error", `Unknown customer_id "${customer_id}"`);
    }
    if (order_id) {
      const order = getOrder(order_id);
      if (!order) throw new ApiError(400, "validation_error", `Unknown order_id "${order_id}"`);
      if (order.customer_id !== customer_id) {
        throw new ApiError(400, "validation_error", `Order "${order_id}" does not belong to customer "${customer_id}"`);
      }
    }

    const ticket = createTicket({
      ticket_id: `tkt_${randomUUID().slice(0, 8)}`,
      customer_id,
      order_id: order_id ?? null,
      channel,
      subject,
      body,
      created_at: new Date().toISOString(),
      status: "open"
    });
    res.status(201).json({ ticket });
  } catch (err) {
    next(err);
  }
});
