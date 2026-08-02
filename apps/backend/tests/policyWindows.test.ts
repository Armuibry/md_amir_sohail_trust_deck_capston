import { describe, expect, it } from "vitest";
import { computeWarrantyStatus, isWithinReturnWindow } from "../src/services/policyWindows.js";
import type { Customer, Order, TicketForAI } from "../src/types/index.js";

function makeOrder(overrides: Partial<Order>): Order {
  return {
    order_id: "ord_test",
    customer_id: "cus_test",
    status: "delivered",
    placed_at: "2026-01-01",
    delivered_at: "2026-01-05",
    eligible_return_until: "2026-01-12",
    total: 1000,
    currency: "INR",
    payment_status: "paid",
    tracking_number: "TRK1",
    items: [{ sku: "SKU1", name: "Widget", quantity: 1, category: "electronics", final_sale: false }],
    ...overrides
  };
}

function makeTicket(createdAt: string): TicketForAI {
  return {
    ticket_id: "tkt_test",
    customer_id: "cus_test",
    order_id: "ord_test",
    channel: "email",
    subject: "",
    body: "",
    created_at: createdAt,
    status: "open",
    triage_category: null,
    triage_priority: null,
    triage_sentiment: null,
    triage_should_escalate: null,
    triage_reason_summary: null
  };
}

function makeCustomer(overrides: Partial<Customer>): Customer {
  return {
    customer_id: "cus_test",
    name: "Test Customer",
    email: "test@example.com",
    tier: "standard",
    country: "IN",
    created_at: "2020-01-01",
    verified: true,
    tags: [],
    ...overrides
  };
}

describe("isWithinReturnWindow", () => {
  it("is eligible when the ticket is raised before the window closes", () => {
    const order = makeOrder({ eligible_return_until: "2026-01-12" });
    const ticket = makeTicket("2026-01-10T10:00:00Z");
    expect(isWithinReturnWindow(order, ticket).eligible).toBe(true);
  });

  it("is not eligible when the ticket is raised after the window closes", () => {
    const order = makeOrder({ eligible_return_until: "2026-01-12" });
    const ticket = makeTicket("2026-02-01T10:00:00Z");
    expect(isWithinReturnWindow(order, ticket).eligible).toBe(false);
  });

  it("is not eligible when there is no order", () => {
    const ticket = makeTicket("2026-01-10T10:00:00Z");
    expect(isWithinReturnWindow(undefined, ticket).eligible).toBe(false);
  });

  it("is not eligible when the order has no return window (e.g. never delivered)", () => {
    const order = makeOrder({ eligible_return_until: null });
    const ticket = makeTicket("2026-01-10T10:00:00Z");
    expect(isWithinReturnWindow(order, ticket).eligible).toBe(false);
  });
});

describe("computeWarrantyStatus", () => {
  it("is eligible within the standard 12-month window for a non-gold customer", () => {
    const order = makeOrder({ delivered_at: "2026-01-05" });
    const customer = makeCustomer({ tier: "standard" });
    const ticket = makeTicket("2026-06-01T00:00:00Z"); // ~5 months later
    const status = computeWarrantyStatus(order, customer, ticket);
    expect(status.eligible).toBe(true);
    expect(status.extendedForGold).toBe(false);
  });

  it("is not eligible past 12 months for a non-gold customer", () => {
    const order = makeOrder({ delivered_at: "2025-01-05" });
    const customer = makeCustomer({ tier: "standard" });
    const ticket = makeTicket("2026-06-01T00:00:00Z"); // ~17 months later
    const status = computeWarrantyStatus(order, customer, ticket);
    expect(status.eligible).toBe(false);
  });

  it("extends to 18 months for a gold-tier customer on eligible hardware", () => {
    const order = makeOrder({ delivered_at: "2025-01-05", items: [{ sku: "S", name: "N", quantity: 1, category: "electronics", final_sale: false }] });
    const customer = makeCustomer({ tier: "gold" });
    const ticket = makeTicket("2026-05-01T00:00:00Z"); // ~16 months later: past standard, within gold-extended
    const status = computeWarrantyStatus(order, customer, ticket);
    expect(status.eligible).toBe(true);
    expect(status.extendedForGold).toBe(true);
  });

  it("does not extend for gold-tier customers on software/final-sale items", () => {
    const order = makeOrder({
      delivered_at: "2025-01-05",
      items: [{ sku: "S", name: "License", quantity: 1, category: "software", final_sale: true }]
    });
    const customer = makeCustomer({ tier: "gold" });
    const ticket = makeTicket("2026-05-01T00:00:00Z");
    const status = computeWarrantyStatus(order, customer, ticket);
    expect(status.extendedForGold).toBe(false);
    expect(status.eligible).toBe(false);
  });

  it("is not eligible when there is no delivery date on file", () => {
    const order = makeOrder({ delivered_at: null });
    const ticket = makeTicket("2026-06-01T00:00:00Z");
    expect(computeWarrantyStatus(order, undefined, ticket).eligible).toBe(false);
  });
});
