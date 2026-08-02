import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

// NOTE: middleware/auth.ts reads process.env.DEMO_TOKEN* at module-import time, so tests rely on
// its documented defaults rather than overriding them here, to avoid an import-order footgun.
// TRUSTDESK_DB_PATH and AI_PROVIDER are read lazily inside function bodies, so those are safe to
// set from a beforeAll hook.
export const TEST_TOKEN = "trustdesk-demo-token";
export const TEST_TOKEN_MANAGER = "trustdesk-demo-token-manager";
export const TEST_TOKEN_ADMIN = "trustdesk-demo-token-admin";

export function setTestDbPath(label: string): void {
  process.env.TRUSTDESK_DB_PATH = path.join(os.tmpdir(), `trustdesk-test-${label}-${randomUUID()}.db`);
  process.env.AI_PROVIDER = "mock";
}

export function authHeader(token: string = TEST_TOKEN): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}
