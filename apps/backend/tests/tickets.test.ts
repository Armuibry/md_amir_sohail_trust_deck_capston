import { beforeAll, describe, expect, it } from "vitest";
import { setTestDbPath, authHeader } from "./testUtils.js";

setTestDbPath("tickets");

const request = (await import("supertest")).default;
const { createApp } = await import("../src/app.js");
const { seed } = await import("../src/db/seed.js");

const app = createApp();

beforeAll(() => {
  seed();
});

describe("tickets API", () => {
  it("rejects requests without a bearer token", async () => {
    const res = await request(app).get("/tickets");
    expect(res.status).toBe(401);
  });

  it("lists all seeded tickets", async () => {
    const res = await request(app).get("/tickets").set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.tickets.length).toBe(8);
    // expected_* answer-key fields must never be exposed via the API
    expect(res.body.tickets[0]).not.toHaveProperty("expected_category");
  });

  it("fetches a single ticket with linked customer and order context", async () => {
    const res = await request(app).get("/tickets/tkt_9001").set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.ticket.ticket_id).toBe("tkt_9001");
    expect(res.body.customer.customer_id).toBe("cus_1001");
    expect(res.body.order.order_id).toBe("ord_5001");
    expect(res.body.ticket).not.toHaveProperty("expected_category");
  });

  it("404s for an unknown ticket", async () => {
    const res = await request(app).get("/tickets/tkt_does_not_exist").set(authHeader());
    expect(res.status).toBe(404);
  });

  it("creates a new ticket linked to a customer/order, with a server-set created_at", async () => {
    const before = Date.now();
    const res = await request(app)
      .post("/tickets")
      .set(authHeader())
      .send({
        customer_id: "cus_1001",
        order_id: "ord_5001",
        channel: "email",
        subject: "New issue",
        body: "Something new is wrong with my order."
      });
    expect(res.status).toBe(201);
    expect(res.body.ticket.ticket_id).toMatch(/^tkt_/);
    expect(res.body.ticket.status).toBe("open");
    expect(new Date(res.body.ticket.created_at).getTime()).toBeGreaterThanOrEqual(before);

    const fetched = await request(app).get(`/tickets/${res.body.ticket.ticket_id}`).set(authHeader());
    expect(fetched.body.ticket.body).toBe("Something new is wrong with my order.");
  });

  it("rejects ticket creation for an order that doesn't belong to the given customer", async () => {
    const res = await request(app)
      .post("/tickets")
      .set(authHeader())
      .send({ customer_id: "cus_1002", order_id: "ord_5001", channel: "email", subject: "x", body: "y" });
    expect(res.status).toBe(400);
  });

  it("rejects ticket creation for an unknown customer", async () => {
    const res = await request(app)
      .post("/tickets")
      .set(authHeader())
      .send({ customer_id: "cus_does_not_exist", channel: "email", subject: "x", body: "y" });
    expect(res.status).toBe(400);
  });
});

describe("documents API", () => {
  it("returns KB-REFUND-001 as a top result for a damaged-item query", async () => {
    const res = await request(app).get("/documents/search?q=damaged item replacement").set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.results.map((r: { doc_id: string }) => r.doc_id)).toContain("KB-REFUND-001");
  });
});
