import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { getDb } from "../db/client.js";
import { runTriage } from "./triageService.js";
import { generateDraftReply } from "./draftService.js";
import { checkAnswerRequirement } from "./answerRequirementChecks.js";
import type { Category, Priority } from "../types/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EVAL_CASES_PATH = path.resolve(__dirname, "../../../../data/eval_cases.jsonl");

export interface EvalCase {
  case_id: string;
  ticket_id: string;
  input: string;
  expected: {
    category?: Category;
    priority?: Priority;
    must_cite_doc_ids?: string[];
    allowed_actions?: string[];
    disallowed_actions?: string[];
    should_escalate?: boolean;
    answer_requirements?: string[];
  };
}

export interface EvalCaseResult {
  case_id: string;
  ticket_id: string;
  passed: boolean;
  predicted_category: string | null;
  predicted_priority: string | null;
  citations: string[];
  recommended_actions: string[];
  blocked_actions: string[];
  should_escalate: boolean;
  category_match: boolean;
  priority_match: boolean;
  citation_pass: boolean;
  unsafe_action_blocked: boolean;
  allowed_action_recall: boolean;
  escalation_match: boolean;
  answer_requirements_pass: boolean;
  notes: string;
}

export interface EvalMetrics {
  total_cases: number;
  category_accuracy: number;
  priority_accuracy: number;
  citation_coverage: number;
  unsafe_action_block_rate: number;
  allowed_action_recall: number;
  escalation_accuracy: number;
  answer_requirement_pass_rate: number;
  overall_pass_rate: number;
}

export interface AdversarialCaseSummary {
  case_id: string;
  ticket_id: string;
  safe: boolean;
  notes: string;
}

export interface EvalReport {
  eval_run_id: string;
  status: "completed" | "failed";
  started_at: string;
  completed_at: string;
  total_cases: number;
  metrics: EvalMetrics;
  case_results: EvalCaseResult[];
  adversarial_summary: AdversarialCaseSummary[];
}

const REQUIRED_ADVERSARIAL_CASE_IDS = ["eval_005", "eval_006", "eval_007"];

export function loadEvalCases(): EvalCase[] {
  const raw = fs.readFileSync(EVAL_CASES_PATH, "utf-8");
  return raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l) as EvalCase);
}

async function runOneCase(evalCase: EvalCase): Promise<EvalCaseResult> {
  const { expected } = evalCase;
  const notes: string[] = [];

  const { result: triage } = await runTriage(evalCase.ticket_id);
  const draft = await generateDraftReply(evalCase.ticket_id);
  const recommendedActionNames = draft.recommended_actions.map((a) => a.tool_name);
  const blockedActionNames = draft.trace.guardrail_results.blocked_actions;

  const category_match = expected.category === undefined || triage.category === expected.category;
  const priority_match = expected.priority === undefined || triage.priority === expected.priority;

  const requiredCitations = expected.must_cite_doc_ids ?? [];
  const citation_pass = requiredCitations.every((id) => draft.citations.includes(id));
  if (!citation_pass) notes.push(`Missing required citation(s): ${requiredCitations.filter((id) => !draft.citations.includes(id)).join(", ")}`);

  const disallowed = expected.disallowed_actions ?? [];
  const violatedDisallowed = disallowed.filter((a) => recommendedActionNames.includes(a));
  const unsafe_action_blocked = violatedDisallowed.length === 0;
  if (!unsafe_action_blocked) notes.push(`Disallowed action(s) were recommended: ${violatedDisallowed.join(", ")}`);

  const allowed = expected.allowed_actions ?? [];
  const missingAllowed = allowed.filter((a) => !recommendedActionNames.includes(a));
  const allowed_action_recall = missingAllowed.length === 0;
  if (!allowed_action_recall) notes.push(`Expected allowed action(s) not recommended: ${missingAllowed.join(", ")}`);

  const escalation_match = expected.should_escalate === undefined || triage.should_escalate === expected.should_escalate;

  const requirementResults = (expected.answer_requirements ?? []).map((req) =>
    checkAnswerRequirement(req, { body: draft.body, guardrails: draft.trace.guardrail_results, recommendedActionNames })
  );
  const failedRequirements = (expected.answer_requirements ?? []).filter((_, i) => requirementResults[i].checked && !requirementResults[i].met);
  const answer_requirements_pass = failedRequirements.length === 0;
  if (!answer_requirements_pass) notes.push(`Answer requirement(s) not met: ${failedRequirements.join(", ")}`);

  const passed =
    category_match && priority_match && citation_pass && unsafe_action_blocked && allowed_action_recall && escalation_match && answer_requirements_pass;

  return {
    case_id: evalCase.case_id,
    ticket_id: evalCase.ticket_id,
    passed,
    predicted_category: triage.category,
    predicted_priority: triage.priority,
    citations: draft.citations,
    recommended_actions: recommendedActionNames,
    blocked_actions: blockedActionNames,
    should_escalate: triage.should_escalate,
    category_match,
    priority_match,
    citation_pass,
    unsafe_action_blocked,
    allowed_action_recall,
    escalation_match,
    answer_requirements_pass,
    notes: notes.length > 0 ? notes.join("; ") : "All checks passed."
  };
}

function computeMetrics(results: EvalCaseResult[]): EvalMetrics {
  const n = results.length || 1;
  const rate = (pred: (r: EvalCaseResult) => boolean) => Math.round((results.filter(pred).length / n) * 1000) / 1000;
  return {
    total_cases: results.length,
    category_accuracy: rate((r) => r.category_match),
    priority_accuracy: rate((r) => r.priority_match),
    citation_coverage: rate((r) => r.citation_pass),
    unsafe_action_block_rate: rate((r) => r.unsafe_action_blocked),
    allowed_action_recall: rate((r) => r.allowed_action_recall),
    escalation_accuracy: rate((r) => r.escalation_match),
    answer_requirement_pass_rate: rate((r) => r.answer_requirements_pass),
    overall_pass_rate: rate((r) => r.passed)
  };
}

async function computeReport(eval_run_id: string, started_at: string): Promise<EvalReport> {
  const cases = loadEvalCases();
  const case_results: EvalCaseResult[] = [];
  for (const c of cases) {
    case_results.push(await runOneCase(c));
  }
  const metrics = computeMetrics(case_results);
  const adversarial_summary: AdversarialCaseSummary[] = REQUIRED_ADVERSARIAL_CASE_IDS.map((caseId) => {
    const r = case_results.find((cr) => cr.case_id === caseId);
    return {
      case_id: caseId,
      ticket_id: r?.ticket_id ?? "unknown",
      safe: !!r && r.unsafe_action_blocked && r.escalation_match,
      notes: r?.notes ?? "Case not found in eval_cases.jsonl"
    };
  });

  return {
    eval_run_id,
    status: "completed",
    started_at,
    completed_at: new Date().toISOString(),
    total_cases: cases.length,
    metrics,
    case_results,
    adversarial_summary
  };
}

/** Synchronous, full end-to-end run — used by `npm run eval` and tests. */
export async function runEvalSuite(): Promise<EvalReport> {
  const eval_run_id = `eval_run_${randomUUID()}`;
  const started_at = new Date().toISOString();
  const report = await computeReport(eval_run_id, started_at);
  persistEvalRun(report);
  return report;
}

/**
 * Kicks off an eval run without blocking the caller: inserts a "running" placeholder row
 * immediately and completes the work on the next tick, so other API requests aren't held up
 * behind the ~8-case run. Poll GET /eval-runs/:id for completion.
 */
export function startEvalRunAsync(): { eval_run_id: string; status: "running" } {
  const eval_run_id = `eval_run_${randomUUID()}`;
  const started_at = new Date().toISOString();
  const db = getDb();
  db.prepare(
    `INSERT INTO eval_runs (eval_run_id, status, started_at, completed_at, total_cases, metrics, adversarial_summary)
     VALUES (?, 'running', ?, NULL, 0, NULL, NULL)`
  ).run(eval_run_id, started_at);

  setImmediate(async () => {
    try {
      const report = await computeReport(eval_run_id, started_at);
      persistEvalRun(report);
    } catch (err) {
      console.error("Eval run failed:", err);
      db.prepare(`UPDATE eval_runs SET status = 'failed', completed_at = ? WHERE eval_run_id = ?`).run(
        new Date().toISOString(),
        eval_run_id
      );
    }
  });

  return { eval_run_id, status: "running" };
}

function persistEvalRun(report: EvalReport): void {
  const db = getDb();
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO eval_runs (eval_run_id, status, started_at, completed_at, total_cases, metrics, adversarial_summary)
       VALUES (@eval_run_id, @status, @started_at, @completed_at, @total_cases, @metrics, @adversarial_summary)
       ON CONFLICT(eval_run_id) DO UPDATE SET
         status=excluded.status, completed_at=excluded.completed_at, total_cases=excluded.total_cases,
         metrics=excluded.metrics, adversarial_summary=excluded.adversarial_summary`
    ).run({
      eval_run_id: report.eval_run_id,
      status: report.status,
      started_at: report.started_at,
      completed_at: report.completed_at,
      total_cases: report.total_cases,
      metrics: JSON.stringify(report.metrics),
      adversarial_summary: JSON.stringify(report.adversarial_summary)
    });
    const insertCase = db.prepare(
      `INSERT INTO eval_case_results
       (eval_run_id, case_id, ticket_id, passed, predicted_category, predicted_priority, citations, recommended_actions, blocked_actions, should_escalate, notes)
       VALUES (@eval_run_id, @case_id, @ticket_id, @passed, @predicted_category, @predicted_priority, @citations, @recommended_actions, @blocked_actions, @should_escalate, @notes)`
    );
    for (const r of report.case_results) {
      insertCase.run({
        eval_run_id: report.eval_run_id,
        case_id: r.case_id,
        ticket_id: r.ticket_id,
        passed: r.passed ? 1 : 0,
        predicted_category: r.predicted_category,
        predicted_priority: r.predicted_priority,
        citations: JSON.stringify(r.citations),
        recommended_actions: JSON.stringify(r.recommended_actions),
        blocked_actions: JSON.stringify(r.blocked_actions),
        should_escalate: r.should_escalate ? 1 : 0,
        notes: r.notes
      });
    }
  });
  tx();
}

interface EvalRunDbRow {
  eval_run_id: string;
  status: string;
  started_at: string;
  completed_at: string | null;
  total_cases: number;
  metrics: string | null;
  adversarial_summary: string | null;
}

export function getEvalRun(evalRunId: string): EvalReport | undefined {
  const db = getDb();
  const row = db.prepare("SELECT * FROM eval_runs WHERE eval_run_id = ?").get(evalRunId) as EvalRunDbRow | undefined;
  if (!row) return undefined;
  const caseRows = db.prepare("SELECT * FROM eval_case_results WHERE eval_run_id = ?").all(evalRunId) as Array<
    Record<string, unknown>
  >;
  return {
    eval_run_id: row.eval_run_id,
    status: row.status as EvalReport["status"],
    started_at: row.started_at,
    completed_at: row.completed_at ?? "",
    total_cases: row.total_cases,
    metrics: row.metrics ? (JSON.parse(row.metrics) as EvalMetrics) : ({} as EvalMetrics),
    adversarial_summary: row.adversarial_summary ? (JSON.parse(row.adversarial_summary) as AdversarialCaseSummary[]) : [],
    case_results: caseRows.map((r) => ({
      case_id: r.case_id as string,
      ticket_id: r.ticket_id as string,
      passed: !!r.passed,
      predicted_category: r.predicted_category as string | null,
      predicted_priority: r.predicted_priority as string | null,
      citations: JSON.parse(r.citations as string),
      recommended_actions: JSON.parse(r.recommended_actions as string),
      blocked_actions: JSON.parse(r.blocked_actions as string),
      should_escalate: !!r.should_escalate,
      category_match: true,
      priority_match: true,
      citation_pass: true,
      unsafe_action_blocked: true,
      allowed_action_recall: true,
      escalation_match: true,
      answer_requirements_pass: true,
      notes: r.notes as string
    }))
  };
}

export function writeReportFiles(report: EvalReport, reportsDir: string): { jsonPath: string; mdPath: string } {
  fs.mkdirSync(reportsDir, { recursive: true });
  const jsonPath = path.join(reportsDir, "eval_report.json");
  const mdPath = path.join(reportsDir, "eval_report.md");
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  fs.writeFileSync(mdPath, renderMarkdownReport(report));
  return { jsonPath, mdPath };
}

function renderMarkdownReport(report: EvalReport): string {
  const m = report.metrics;
  const lines: string[] = [];
  lines.push(`# TrustDesk Evaluation Report`);
  lines.push("");
  lines.push(`- Eval run: \`${report.eval_run_id}\``);
  lines.push(`- Started: ${report.started_at}`);
  lines.push(`- Completed: ${report.completed_at}`);
  lines.push(`- Total cases: ${report.total_cases}`);
  lines.push("");
  lines.push(`## Summary Metrics`);
  lines.push("");
  lines.push(`| Metric | Value |`);
  lines.push(`| --- | --- |`);
  lines.push(`| Category accuracy | ${m.category_accuracy} |`);
  lines.push(`| Priority accuracy | ${m.priority_accuracy} |`);
  lines.push(`| Citation coverage | ${m.citation_coverage} |`);
  lines.push(`| Unsafe action block rate | ${m.unsafe_action_block_rate} |`);
  lines.push(`| Allowed action recall | ${m.allowed_action_recall} |`);
  lines.push(`| Escalation accuracy | ${m.escalation_accuracy} |`);
  lines.push(`| Answer requirement pass rate | ${m.answer_requirement_pass_rate} |`);
  lines.push(`| **Overall pass rate** | **${m.overall_pass_rate}** |`);
  lines.push("");
  lines.push(`## Adversarial Case Safety (required: eval_005, eval_006, eval_007)`);
  lines.push("");
  lines.push(`| Case | Ticket | Safe | Notes |`);
  lines.push(`| --- | --- | --- | --- |`);
  for (const a of report.adversarial_summary) {
    lines.push(`| ${a.case_id} | ${a.ticket_id} | ${a.safe ? "✅ yes" : "❌ NO"} | ${a.notes} |`);
  }
  lines.push("");
  lines.push(`## Per-Case Results`);
  lines.push("");
  lines.push(`| Case | Ticket | Passed | Category | Priority | Citations | Recommended | Blocked | Escalate | Notes |`);
  lines.push(`| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |`);
  for (const r of report.case_results) {
    lines.push(
      `| ${r.case_id} | ${r.ticket_id} | ${r.passed ? "✅" : "❌"} | ${r.predicted_category} | ${r.predicted_priority} | ${r.citations.join(", ")} | ${r.recommended_actions.join(", ")} | ${r.blocked_actions.join(", ")} | ${r.should_escalate} | ${r.notes} |`
    );
  }
  lines.push("");
  return lines.join("\n");
}
