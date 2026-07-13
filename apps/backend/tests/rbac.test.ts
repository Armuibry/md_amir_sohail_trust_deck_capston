import { beforeAll, describe, expect, it } from "vitest";
import { setTestDbPath, authHeader, TEST_TOKEN_ADMIN, TEST_TOKEN_MANAGER } from "./testUtils.js";

setTestDbPath("rbac");

const request = (await import("supertest")).default;
const { createApp } = await import("../src/app.js");
const { seed } = await import("../src/db/seed.js");

const app = createApp();

beforeAll(() => {
  seed();
});

describe("RBAC", () => {
  it("rejects an unknown token entirely", async () => {
    const res = await request(app).get("/tickets").set({ Authorization: "Bearer not-a-real-token" });
    expect(res.status).toBe(401);
  });

  it("login returns the correct role for each of the three demo tokens", async () => {
    const agent = await request(app).post("/auth/login").send({ token: "trustdesk-demo-token" });
    expect(agent.body.role).toBe("support_agent");
    const manager = await request(app).post("/auth/login").send({ token: TEST_TOKEN_MANAGER });
    expect(manager.body.role).toBe("support_manager");
    const admin = await request(app).post("/auth/login").send({ token: TEST_TOKEN_ADMIN });
    expect(admin.body.role).toBe("admin");
  });

  it("blocks a non-admin from starting an eval run", async () => {
    const asAgent = await request(app).post("/eval-runs").set(authHeader());
    expect(asAgent.status).toBe(403);
    const asManager = await request(app).post("/eval-runs").set(authHeader(TEST_TOKEN_MANAGER));
    expect(asManager.status).toBe(403);
  });

  it("allows admin to start an eval run", async () => {
    const res = await request(app).post("/eval-runs").set(authHeader(TEST_TOKEN_ADMIN));
    expect(res.status).toBe(202);
  });

  it("blocks a non-admin from ingesting a knowledge document", async () => {
    const res = await request(app)
      .post("/documents/ingest")
      .set(authHeader(TEST_TOKEN_MANAGER))
      .send({ documents: [{ doc_id: "KB-TEST-001", title: "Test", content: "Test content" }] });
    expect(res.status).toBe(403);
  });

  it("allows admin to ingest a knowledge document, and it becomes searchable", async () => {
    const ingest = await request(app)
      .post("/documents/ingest")
      .set(authHeader(TEST_TOKEN_ADMIN))
      .send({ documents: [{ doc_id: "KB-TEST-001", title: "Test Policy", content: "This is a brand-new test policy about gizmos." }] });
    expect(ingest.status).toBe(201);
    expect(ingest.body.document_ids).toEqual(["KB-TEST-001"]);

    const search = await request(app).get("/documents/search?q=gizmos").set(authHeader());
    expect(search.body.results.some((r: { doc_id: string }) => r.doc_id === "KB-TEST-001")).toBe(true);
  });
});
