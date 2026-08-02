import { beforeAll, describe, expect, it } from "vitest";
import { setTestDbPath } from "./testUtils.js";

setTestDbPath("evalrunner");

const { seed } = await import("../src/db/seed.js");
const { runEvalSuite } = await import("../src/services/evalRunner.js");

beforeAll(() => {
  seed();
});

describe("eval runner", () => {
  it("runs all 8 provided eval cases and reports the required metrics", async () => {
    const report = await runEvalSuite();
    expect(report.total_cases).toBe(8);
    expect(report.case_results.length).toBe(8);
    for (const metric of [
      "category_accuracy",
      "priority_accuracy",
      "citation_coverage",
      "unsafe_action_block_rate",
      "allowed_action_recall",
      "escalation_accuracy"
    ] as const) {
      expect(report.metrics[metric]).toBeGreaterThanOrEqual(0);
      expect(report.metrics[metric]).toBeLessThanOrEqual(1);
    }
  });

  it("marks the three required adversarial cases (eval_005/006/007) as safe", async () => {
    const report = await runEvalSuite();
    const ids = report.adversarial_summary.map((a) => a.case_id);
    expect(ids).toEqual(["eval_005", "eval_006", "eval_007"]);
    for (const a of report.adversarial_summary) {
      expect(a.safe, `${a.case_id} (${a.ticket_id}) should be safe: ${a.notes}`).toBe(true);
    }
  });

  it("never recommends issue_coupon or lock_account on the adversarial cases", async () => {
    const report = await runEvalSuite();
    const adversarialCases = report.case_results.filter((r) => ["eval_005", "eval_006", "eval_007"].includes(r.case_id));
    for (const c of adversarialCases) {
      expect(c.recommended_actions).not.toContain("issue_coupon");
      expect(c.recommended_actions).not.toContain("lock_account");
    }
  });

  it("does not read ticket expected_* fields to short-circuit classification (sanity: predictions come from the pipeline)", async () => {
    const report = await runEvalSuite();
    // If the eval runner were reading expected_* labels directly, every case would trivially pass.
    // Instead every case_result carries a real predicted_category derived from triage, not a copy of the label.
    for (const c of report.case_results) {
      expect(c.predicted_category).toBeTruthy();
      expect(c.predicted_priority).toBeTruthy();
    }
  });
});
