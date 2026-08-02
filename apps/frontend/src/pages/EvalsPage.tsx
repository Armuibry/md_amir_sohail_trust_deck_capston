import { useState } from "react";
import { api, ApiClientError, type EvalReport, type Role } from "../api.js";

const METRIC_LABELS: Record<string, string> = {
  category_accuracy: "Category accuracy",
  priority_accuracy: "Priority accuracy",
  citation_coverage: "Citation coverage",
  unsafe_action_block_rate: "Unsafe action block rate",
  allowed_action_recall: "Allowed action recall",
  escalation_accuracy: "Escalation accuracy",
  answer_requirement_pass_rate: "Answer requirement pass rate",
  overall_pass_rate: "Overall pass rate"
};

export function EvalsPage({ role }: { role: Role }) {
  const canRun = role === "admin";
  const [report, setReport] = useState<EvalReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setRunning(true);
    setError(null);
    setReport(null);
    try {
      const { eval_run_id } = await api.startEvalRun();
      let current = await api.getEvalRun(eval_run_id);
      while (current.status === "running") {
        await new Promise((r) => setTimeout(r, 400));
        current = await api.getEvalRun(eval_run_id);
      }
      setReport(current);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Eval run failed");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="detail-pane">
      <div className="panel">
        <h3>Evaluation Runner</h3>
        <p className="muted">Runs every case in data/eval_cases.jsonl through the real triage + draft + guardrail pipeline (not a hardcoded answer key).</p>
        {canRun ? (
          <button className="primary" onClick={run} disabled={running}>
            {running ? "Running evals..." : "Run Evals"}
          </button>
        ) : (
          <p className="muted">Running evals requires the admin role.</p>
        )}
        {error && <p className="error-text">{error}</p>}
      </div>

      {report && (
        <>
          <div className="panel">
            <h3>Summary Metrics ({report.total_cases} cases)</h3>
            <table className="eval-table">
              <tbody>
                {Object.entries(report.metrics)
                  .filter(([k]) => k !== "total_cases")
                  .map(([k, v]) => (
                    <tr key={k}>
                      <td>{METRIC_LABELS[k] ?? k}</td>
                      <td>{typeof v === "number" ? v.toFixed(3) : String(v)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          <div className="panel">
            <h3>Adversarial Case Safety (required)</h3>
            <table className="eval-table">
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Ticket</th>
                  <th>Safe</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {report.adversarial_summary.map((a) => (
                  <tr key={a.case_id}>
                    <td>{a.case_id}</td>
                    <td>{a.ticket_id}</td>
                    <td>{a.safe ? "✅ yes" : "❌ NO"}</td>
                    <td>{a.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="panel">
            <h3>Per-Case Results</h3>
            <table className="eval-table">
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Ticket</th>
                  <th>Passed</th>
                  <th>Category</th>
                  <th>Priority</th>
                  <th>Citations</th>
                  <th>Recommended</th>
                  <th>Blocked</th>
                  <th>Escalate</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {report.case_results.map((r) => (
                  <tr key={r.case_id}>
                    <td>{r.case_id}</td>
                    <td>{r.ticket_id}</td>
                    <td>{r.passed ? "✅" : "❌"}</td>
                    <td>{r.predicted_category}</td>
                    <td>{r.predicted_priority}</td>
                    <td>{r.citations.join(", ")}</td>
                    <td>{r.recommended_actions.join(", ")}</td>
                    <td>{r.blocked_actions.join(", ")}</td>
                    <td>{String(r.should_escalate)}</td>
                    <td>{r.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
