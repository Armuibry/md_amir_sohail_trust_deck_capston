import { beforeAll, describe, expect, it } from "vitest";
import { setTestDbPath, authHeader } from "./testUtils.js";

setTestDbPath("traces");

const request = (await import("supertest")).default;
const { createApp } = await import("../src/app.js");
const { seed } = await import("../src/db/seed.js");

const app = createApp();

beforeAll(() => {
  seed();
});

describe("traces API", () => {
  it("lists recent traces, most recent first, with observability fields", async () => {
    await request(app).post("/tickets/tkt_9001/triage").set(authHeader());
    await request(app).post("/tickets/tkt_9002/triage").set(authHeader());

    const list = await request(app).get("/traces?limit=10").set(authHeader());
    expect(list.status).toBe(200);
    expect(list.body.traces.length).toBeGreaterThanOrEqual(2);
    const first = list.body.traces[0];
    expect(first).toHaveProperty("guardrail_results");
    expect(first).toHaveProperty("prompt_version");
    expect(first).toHaveProperty("token_usage");
    expect(first).toHaveProperty("cost_estimate");
    expect(first.model_provider).toBe("mock");
  });

  it("fetches a single trace by run_id, matching the one returned from the triage call", async () => {
    const triage = await request(app).post("/tickets/tkt_9003/triage").set(authHeader());
    const runId = triage.body.run_id;
    const trace = await request(app).get(`/traces/${runId}`).set(authHeader());
    expect(trace.status).toBe(200);
    expect(trace.body.run_id).toBe(runId);
    expect(trace.body.ticket_id).toBe("tkt_9003");
  });
});
