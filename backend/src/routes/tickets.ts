import { Router } from "express";
import { getCustomer, getOrder, listTickets, getTicketForAI } from "../db/repository.js";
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
