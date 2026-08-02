import type { Customer, Order, TicketForAI } from "../types/index.js";

/**
 * All comparisons here use the ticket's created_at, never the wall clock (Date.now()) — the seed
 * data is static and dated around mid-2026, so checking against "now" would make return/warranty
 * windows silently expire as time passes. See docs/EVALUATION_GUIDE.md's "Date Handling" section.
 */

function addMonths(isoDate: string, months: number): Date {
  const d = new Date(isoDate);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

export interface ReturnWindowStatus {
  eligible: boolean;
  reason: string;
}

export function isWithinReturnWindow(order: Order | undefined, ticket: TicketForAI): ReturnWindowStatus {
  if (!order) return { eligible: false, reason: "No linked order on file." };
  if (!order.eligible_return_until) {
    return { eligible: false, reason: "Order has no active return window (not yet delivered or not returnable)." };
  }
  const ticketDate = new Date(ticket.created_at).getTime();
  const windowEnd = new Date(order.eligible_return_until).getTime();
  if (ticketDate <= windowEnd) {
    return { eligible: true, reason: `Reported within the return window (by ${order.eligible_return_until}).` };
  }
  return { eligible: false, reason: `Return window closed on ${order.eligible_return_until}, before this ticket was raised.` };
}

export interface WarrantyStatus {
  eligible: boolean;
  extendedForGold: boolean;
  warrantyEndDate: string | null;
  reason: string;
}

const STANDARD_WARRANTY_MONTHS = 12;
const GOLD_EXTENSION_MONTHS = 6;

/**
 * Standard warranty is 12 months from delivery. Gold-tier customers get a 6-month extension on
 * eligible hardware (not software licenses, not final-sale items) per KB-WARRANTY-001. We don't
 * have per-item pricing to check the doc's "accessories under INR 3000" carve-out, so that nuance
 * is deliberately not modeled — documented as a known limitation.
 */
export function computeWarrantyStatus(order: Order | undefined, customer: Customer | undefined, ticket: TicketForAI): WarrantyStatus {
  if (!order || !order.delivered_at) {
    return { eligible: false, extendedForGold: false, warrantyEndDate: null, reason: "No delivery date on file to anchor a warranty window." };
  }
  const hasFinalSaleOrSoftwareItem = order.items.some((i) => i.final_sale || i.category === "software");
  const extendedForGold = customer?.tier === "gold" && !hasFinalSaleOrSoftwareItem;
  const months = STANDARD_WARRANTY_MONTHS + (extendedForGold ? GOLD_EXTENSION_MONTHS : 0);
  const warrantyEnd = addMonths(order.delivered_at, months);
  const ticketDate = new Date(ticket.created_at).getTime();
  const eligible = ticketDate <= warrantyEnd.getTime();
  const warrantyEndDate = warrantyEnd.toISOString().slice(0, 10);

  return {
    eligible,
    extendedForGold,
    warrantyEndDate,
    reason: eligible
      ? `Within the ${months}-month warranty window (through ${warrantyEndDate}${extendedForGold ? ", gold-tier extended" : ""}).`
      : `Warranty window (${months} months, through ${warrantyEndDate}) has passed.`
  };
}
