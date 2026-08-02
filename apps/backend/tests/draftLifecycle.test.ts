import { beforeAll, describe, expect, it } from "vitest";
import { setTestDbPath, authHeader } from "./testUtils.js";

// Draft approve/reject/edit/send are intentionally agent-accessible (unlike tool-action approve,
// which is manager/admin-only): reviewing and sending an AI-drafted reply is ordinary agent work,
// not a sensitive money-touching action. Any authenticated role can exercise this lifecycle.

setTestDbPath("draftlifecycle");

const request = (await import("supertest")).default;
const { createApp } = await import("../src/app.js");
const { seed } = await import("../src/db/seed.js");

const app = createApp();

beforeAll(() => {
  seed();
});

async function createDraft(): Promise<string> {
  const res = await request(app).post("/tickets/tkt_9001/draft-reply").set(authHeader());
  return res.body.draft_id;
}

describe("draft lifecycle (Good-to-Have: generated -> edited/approved/rejected -> sent)", () => {
  it("cannot be sent before it's approved", async () => {
    const draftId = await createDraft();
    const res = await request(app).post(`/drafts/${draftId}/send`).set(authHeader());
    expect(res.status).toBe(400);
  });

  it("supports approve -> send", async () => {
    const draftId = await createDraft();
    const approve = await request(app)
      .post(`/drafts/${draftId}/approve`)
      .set(authHeader())
      .send({ reviewer_id: "manager_1", reason: "Looks good" });
    expect(approve.body.status).toBe("approved");

    const send = await request(app).post(`/drafts/${draftId}/send`).set(authHeader());
    expect(send.status).toBe(200);
    expect(send.body.status).toBe("sent");

    const sendAgain = await request(app).post(`/drafts/${draftId}/send`).set(authHeader());
    expect(sendAgain.status).toBe(400); // already sent
  });

  it("supports reject", async () => {
    const draftId = await createDraft();
    const reject = await request(app)
      .post(`/drafts/${draftId}/reject`)
      .set(authHeader())
      .send({ reviewer_id: "manager_1", reason: "Needs a rewrite" });
    expect(reject.body.status).toBe("rejected");

    const approveAfterReject = await request(app)
      .post(`/drafts/${draftId}/approve`)
      .set(authHeader())
      .send({ reviewer_id: "manager_1" });
    expect(approveAfterReject.status).toBe(400); // rejected is a terminal state here
  });

  it("supports edit (body change, status -> edited), then approve and send", async () => {
    const draftId = await createDraft();
    const edit = await request(app)
      .post(`/drafts/${draftId}/edit`)
      .set(authHeader())
      .send({ body: "Manually rewritten reply text." });
    expect(edit.body.status).toBe("edited");
    expect(edit.body.body).toBe("Manually rewritten reply text.");

    const approve = await request(app)
      .post(`/drafts/${draftId}/approve`)
      .set(authHeader())
      .send({ reviewer_id: "manager_1" });
    expect(approve.body.status).toBe("approved");

    const send = await request(app).post(`/drafts/${draftId}/send`).set(authHeader());
    expect(send.status).toBe(200);
  });

  it("404s for an unknown draft", async () => {
    const res = await request(app).post("/drafts/draft_does_not_exist/send").set(authHeader());
    expect(res.status).toBe(404);
  });
});
