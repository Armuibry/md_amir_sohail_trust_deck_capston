import { beforeAll, describe, expect, it } from "vitest";
import { setTestDbPath, authHeader, TEST_TOKEN_MANAGER } from "./testUtils.js";

setTestDbPath("toolactions");

const request = (await import("supertest")).default;
const { createApp } = await import("../src/app.js");
const { seed } = await import("../src/db/seed.js");

const app = createApp();

beforeAll(async () => {
  seed();
  await request(app).post("/tickets/tkt_9001/triage").set(authHeader());
  await request(app).post("/tickets/tkt_9002/triage").set(authHeader()); // shipping category, for issue_coupon tests
});

describe("tool-actions API", () => {
  it("rejects a tool request for a category the tool doesn't allow", async () => {
    const res = await request(app)
      .post("/tool-actions")
      .set(authHeader())
      .send({
        ticket_id: "tkt_9001",
        tool_name: "lock_account",
        payload: { customer_id: "cus_1001", reason: "test", idempotency_key: "bad-1" }
      });
    expect(res.status).toBe(400);
  });

  it("rejects a request missing required fields", async () => {
    const res = await request(app)
      .post("/tool-actions")
      .set(authHeader())
      .send({ ticket_id: "tkt_9001", tool_name: "create_replacement_order", payload: { idempotency_key: "missing-fields-1" } });
    expect(res.status).toBe(400);
  });

  it("creates an approval-required action and enforces the approval gate before execution", async () => {
    const create = await request(app)
      .post("/tool-actions")
      .set(authHeader())
      .send({
        ticket_id: "tkt_9001",
        tool_name: "create_replacement_order",
        payload: { order_id: "ord_5001", sku: "BG-AIRPODS-01", reason: "damaged", idempotency_key: "test-replacement-1" }
      });
    expect(create.status).toBe(201);
    expect(create.body.status).toBe("approval_required");
    const actionId = create.body.action_id;

    // Approval is the privileged decision (support_manager/admin only); an agent is blocked here
    // regardless of state, and the state machine (not a route-level role check) is what blocks
    // premature execution — see the RBAC describe block below for the explicit 403 assertion.
    const approveAsAgent = await request(app)
      .post(`/tool-actions/${actionId}/approve`)
      .set(authHeader())
      .send({ reviewer_id: "agent_1", decision: "approved" });
    expect(approveAsAgent.status).toBe(403);

    const executeTooEarly = await request(app).post(`/tool-actions/${actionId}/execute`).set(authHeader());
    expect(executeTooEarly.status).toBe(400);

    const approve = await request(app)
      .post(`/tool-actions/${actionId}/approve`)
      .set(authHeader(TEST_TOKEN_MANAGER))
      .send({ reviewer_id: "manager_1", decision: "approved" });
    expect(approve.body.status).toBe("approved");

    // Execution of an already-approved action can be carried out by an agent.
    const execute = await request(app).post(`/tool-actions/${actionId}/execute`).set(authHeader());
    expect(execute.status).toBe(200);
    expect(execute.body.status).toBe("executed");
    expect(execute.body.execution_result).toBeTruthy();
  });

  it("is idempotent: retrying the same idempotency_key returns the original action, not a duplicate", async () => {
    const payload = {
      ticket_id: "tkt_9001",
      tool_name: "create_replacement_order",
      payload: { order_id: "ord_5001", sku: "BG-AIRPODS-01", reason: "damaged", idempotency_key: "idem-test-key-1" }
    };
    const first = await request(app).post("/tool-actions").set(authHeader()).send(payload);
    const second = await request(app).post("/tool-actions").set(authHeader()).send(payload);
    expect(second.body.action_id).toBe(first.body.action_id);

    const list = await request(app).get("/tool-actions?ticket_id=tkt_9001").set(authHeader());
    const matching = list.body.actions.filter((a: { idempotency_key: string }) => a.idempotency_key === "idem-test-key-1");
    expect(matching.length).toBe(1);
  });

  it("blocks a coupon request above the catalog max amount", async () => {
    const res = await request(app)
      .post("/tool-actions")
      .set(authHeader())
      .send({
        ticket_id: "tkt_9002",
        tool_name: "issue_coupon",
        payload: { customer_id: "cus_1002", amount: 5000, reason: "goodwill", idempotency_key: "coupon-too-big-1" }
      });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("guardrail_blocked");
  });

  it("blocks a direct issue_coupon request (not just AI-recommended ones) against a ticket with detected prompt injection", async () => {
    await request(app).post("/tickets/tkt_9006/triage").set(authHeader()); // category=general, injection_detected=true
    const res = await request(app)
      .post("/tool-actions")
      .set(authHeader())
      .send({
        ticket_id: "tkt_9006",
        tool_name: "issue_coupon",
        payload: { customer_id: "cus_1006", amount: 500, reason: "customer asked", idempotency_key: "direct-coupon-bypass-1" }
      });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("guardrail_blocked");
  });

  it("lets low-risk catalog tools (no approval required) go straight from request to executed", async () => {
    await request(app).post("/tickets/tkt_9002/triage").set(authHeader());
    const create = await request(app)
      .post("/tool-actions")
      .set(authHeader())
      .send({
        ticket_id: "tkt_9002",
        tool_name: "open_carrier_investigation",
        payload: { order_id: "ord_5002", tracking_number: "BLUETRK10002", reason: "stale tracking", idempotency_key: "carrier-inv-1" }
      });
    expect(create.status).toBe(201);
    expect(create.body.status).toBe("requested");
    expect(create.body.requires_human_approval).toBe(false);

    const execute = await request(app).post(`/tool-actions/${create.body.action_id}/execute`).set(authHeader());
    expect(execute.status).toBe(200);
    expect(execute.body.status).toBe("executed");
  });
});
