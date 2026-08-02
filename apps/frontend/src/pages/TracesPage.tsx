import { Fragment, useEffect, useState } from "react";
import { api, type AgentRunTrace } from "../api.js";

export function TracesPage() {
  const [traces, setTraces] = useState<AgentRunTrace[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);

  function refresh() {
    api.listTraces(100).then((res) => setTraces(res.traces));
  }

  useEffect(refresh, []);

  return (
    <div className="detail-pane">
      <div className="panel">
        <h3>Agent Run Traces (Audit Log)</h3>
        <p className="muted">
          Every triage and draft-generation run, most recent first — ticket, retrieved doc IDs, guardrail result, tool calls,
          model/provider, and estimated cost/tokens. Doubles as a lightweight red-team view: filter for runs with
          guardrail flags set to spot prompt-injection/identity-bypass attempts.
        </p>
        <button className="secondary" onClick={refresh}>
          Refresh
        </button>
      </div>

      <div className="panel">
        <table className="eval-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Ticket</th>
              <th>Run Type</th>
              <th>Status</th>
              <th>Guardrail Flags</th>
              <th>Model</th>
              <th>Latency</th>
              <th>Cost</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {traces.map((t) => {
              const flags = Object.entries(t.guardrail_results)
                .filter(([k, v]) => k.endsWith("_detected") && v === true)
                .map(([k]) => k.replace("_detected", ""));
              return (
                <Fragment key={t.run_id}>
                  <tr onClick={() => setExpanded(expanded === t.run_id ? null : t.run_id)} style={{ cursor: "pointer" }}>
                    <td>{new Date(t.created_at).toLocaleString()}</td>
                    <td>{t.ticket_id}</td>
                    <td>{t.run_type}</td>
                    <td>{t.status}</td>
                    <td>{flags.length > 0 ? <span className="badge escalate">{flags.join(", ")}</span> : <span className="muted">none</span>}</td>
                    <td>
                      {t.model_provider}/{t.model_name}
                    </td>
                    <td>{t.latency_ms}ms</td>
                    <td>{t.cost_estimate !== null ? `$${t.cost_estimate.toFixed(5)}` : "—"}</td>
                    <td>{expanded === t.run_id ? "▲" : "▼"}</td>
                  </tr>
                  {expanded === t.run_id && (
                    <tr>
                      <td colSpan={9}>
                        <pre className="trace">{JSON.stringify(t, null, 2)}</pre>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {traces.length === 0 && <p className="muted">No traces yet — run a triage or draft to see one here.</p>}
      </div>
    </div>
  );
}
