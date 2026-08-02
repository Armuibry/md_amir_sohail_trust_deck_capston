import { beforeAll, describe, expect, it } from "vitest";
import { setTestDbPath, authHeader } from "./testUtils.js";

setTestDbPath("feedback");

const request = (await import("supertest")).default;
const { createApp } = await import("../src/app.js");
const { seed } = await import("../src/db/seed.js");

const app = createApp();

beforeAll(() => {
  seed();
});

describe("feedback API", () => {
  it("rejects an invalid rating", async () => {
    const res = await request(app).post("/feedback").set(authHeader()).send({ ticket_id: "tkt_9001", rating: 7 });
    expect(res.status).toBe(400);
  });

  it("records feedback tied to a ticket and draft", async () => {
    const draftRes = await request(app).post("/tickets/tkt_9001/draft-reply").set(authHeader());
    const draft_id = draftRes.body.draft_id;

    const create = await request(app)
      .post("/feedback")
      .set(authHeader())
      .send({ ticket_id: "tkt_9001", draft_id, rating: 4, reason: "Mostly good, missed the photo request emphasis" });
    expect(create.status).toBe(201);
    expect(create.body.feedback_id).toBeTruthy();

    const list = await request(app).get("/feedback?ticket_id=tkt_9001").set(authHeader());
    expect(list.body.feedback.some((f: { feedback_id: string }) => f.feedback_id === create.body.feedback_id)).toBe(true);
  });

  it("accepts a corrected_response for low-rated feedback", async () => {
    const res = await request(app)
      .post("/feedback")
      .set(authHeader())
      .send({ ticket_id: "tkt_9002", rating: 2, reason: "Tone was off", corrected_response: "A better version of the reply." });
    expect(res.status).toBe(201);
    expect(res.body.corrected_response).toBe("A better version of the reply.");
  });
});
