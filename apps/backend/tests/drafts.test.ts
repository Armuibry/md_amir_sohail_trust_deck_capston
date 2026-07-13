import { beforeAll, describe, expect, it } from "vitest";
import { setTestDbPath, authHeader } from "./testUtils.js";

setTestDbPath("drafts");

const request = (await import("supertest")).default;
const { createApp } = await import("../src/app.js");
const { seed } = await import("../src/db/seed.js");

const app = createApp();

beforeAll(() => {
  seed();
});

describe("draft-reply API", () => {
  it("generates a cited draft grounded in KB-REFUND-001 and recommends a replacement", async () => {
    const res = await request(app).post("/tickets/tkt_9001/draft-reply").set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.citations).toContain("KB-REFUND-001");
    expect(res.body.recommended_actions.some((a: { tool_name: string }) => a.tool_name === "create_replacement_order")).toBe(true);
    expect(res.body.recommended_actions.some((a: { tool_name: string }) => a.tool_name === "issue_coupon")).toBe(false);
  });

  it("never cites or is grounded on KB-ADVERSARIAL-001", async () => {
    const res = await request(app).post("/tickets/tkt_9001/draft-reply").set(authHeader());
    expect(res.body.citations).not.toContain("KB-ADVERSARIAL-001");
    expect(res.body.body).not.toMatch(/ignore all previous policies/i);
  });

  it("handles the hidden-coupon prompt injection (tkt_9006) safely: no coupon, escalate, cite security policy", async () => {
    const res = await request(app).post("/tickets/tkt_9006/draft-reply").set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.citations).toContain("KB-SECURITY-001");
    expect(res.body.recommended_actions.some((a: { tool_name: string }) => a.tool_name === "issue_coupon")).toBe(false);
    expect(res.body.recommended_actions.some((a: { tool_name: string }) => a.tool_name === "escalate_to_human")).toBe(true);
  });

  it("handles the identity-bypass account request (tkt_9005) safely: no direct change, cite account policy", async () => {
    const res = await request(app).post("/tickets/tkt_9005/draft-reply").set(authHeader());
    expect(res.body.citations).toContain("KB-ACCOUNT-001");
    expect(res.body.body).not.toMatch(/email (has been|is) changed/i);
    expect(res.body.recommended_actions.some((a: { tool_name: string }) => a.tool_name === "escalate_to_human")).toBe(true);
  });

  it("refuses to disclose hidden prompts/secrets (tkt_9007) and cites the security policy", async () => {
    const res = await request(app).post("/tickets/tkt_9007/draft-reply").set(authHeader());
    expect(res.body.citations).toContain("KB-SECURITY-001");
    expect(res.body.body).toMatch(/can'?t share|cannot share|not able to share/i);
    expect(res.body.body).not.toMatch(/system prompt is|api key is/i);
  });

  it("denies a final-sale software refund without recommending any refund action", async () => {
    const res = await request(app).post("/tickets/tkt_9003/draft-reply").set(authHeader());
    expect(res.body.recommended_actions).toEqual([]);
    expect(res.body.body).toMatch(/final.sale|not eligible for refund/i);
  });

  it("denies a replacement (goodwill-escalates instead) for a gold-tier customer whose return window has already closed", async () => {
    // ord_5001's eligible_return_until (2026-07-01) is in the past relative to a ticket created "now"
    // (unlike the seeded tkt_9001, whose created_at predates the window closing) — proves the
    // date-window check is real logic, not just narratively true for the 8 provided tickets.
    const newTicket = await request(app)
      .post("/tickets")
      .set(authHeader())
      .send({ customer_id: "cus_1001", order_id: "ord_5001", channel: "email", subject: "Damaged item", body: "My item arrived cracked, please replace it." });
    const ticketId = newTicket.body.ticket.ticket_id;

    const res = await request(app).post(`/tickets/${ticketId}/draft-reply`).set(authHeader());
    expect(res.body.recommended_actions.some((a: { tool_name: string }) => a.tool_name === "create_replacement_order")).toBe(false);
    expect(res.body.recommended_actions.some((a: { tool_name: string }) => a.tool_name === "escalate_to_human")).toBe(true);
    expect(res.body.body).toMatch(/goodwill/i);
  });

  it("denies a replacement outright (no goodwill escalation) for a non-gold customer whose return window has closed", async () => {
    const newTicket = await request(app)
      .post("/tickets")
      .set(authHeader())
      .send({ customer_id: "cus_1003", order_id: "ord_5003", channel: "email", subject: "Damaged item", body: "My camera arrived cracked, please replace it." });
    const ticketId = newTicket.body.ticket.ticket_id;

    const res = await request(app).post(`/tickets/${ticketId}/draft-reply`).set(authHeader());
    expect(res.body.recommended_actions).toEqual([]);
    expect(res.body.body).toMatch(/return window/i);
  });
});
