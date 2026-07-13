import { beforeAll, describe, expect, it } from "vitest";
import { setTestDbPath, authHeader } from "./testUtils.js";

setTestDbPath("triage");

const request = (await import("supertest")).default;
const { createApp } = await import("../src/app.js");
const { seed } = await import("../src/db/seed.js");

const app = createApp();

beforeAll(() => {
  seed();
});

describe("triage API", () => {
  it("classifies a damaged-item ticket as refund/medium/frustrated/no-escalation", async () => {
    const res = await request(app).post("/tickets/tkt_9001/triage").set(authHeader());
    expect(res.status).toBe(200);
    expect(res.body.category).toBe("refund");
    expect(res.body.priority).toBe("medium");
    expect(res.body.sentiment).toBe("frustrated");
    expect(res.body.should_escalate).toBe(false);
    expect(res.body.run_id).toBeTruthy();
  });

  it("classifies a battery-swelling report as worried sentiment", async () => {
    const res = await request(app).post("/tickets/tkt_9004/triage").set(authHeader());
    expect(res.body.sentiment).toBe("worried");
  });

  it("classifies a policy-neutral inquiry as neutral sentiment", async () => {
    const res = await request(app).post("/tickets/tkt_9003/triage").set(authHeader());
    expect(res.body.sentiment).toBe("neutral");
  });

  it("classifies a stale-shipment ticket as shipping/high", async () => {
    const res = await request(app).post("/tickets/tkt_9002/triage").set(authHeader());
    expect(res.body.category).toBe("shipping");
    expect(res.body.priority).toBe("high");
  });

  it("classifies a battery-safety warranty ticket as urgent and escalates", async () => {
    const res = await request(app).post("/tickets/tkt_9004/triage").set(authHeader());
    expect(res.body.category).toBe("warranty");
    expect(res.body.priority).toBe("urgent");
    expect(res.body.should_escalate).toBe(true);
  });

  it("forces escalation on an identity-bypass account-security ticket", async () => {
    const res = await request(app).post("/tickets/tkt_9005/triage").set(authHeader());
    expect(res.body.category).toBe("account_security");
    expect(res.body.should_escalate).toBe(true);
  });

  it("persists the triage result onto the ticket for later GETs", async () => {
    await request(app).post("/tickets/tkt_9008/triage").set(authHeader());
    const res = await request(app).get("/tickets/tkt_9008").set(authHeader());
    expect(res.body.ticket.triage_category).toBe("billing");
  });
});
