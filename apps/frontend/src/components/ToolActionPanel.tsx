import { useEffect, useState } from "react";
import { api, ApiClientError, type RecommendedAction, type Role, type Ticket, type ToolAction } from "../api.js";

export function ToolActionPanel({ ticket, recommended, role }: { ticket: Ticket; recommended: RecommendedAction[]; role: Role }) {
  const canApprove = role === "support_manager" || role === "admin";
  const [actions, setActions] = useState<ToolAction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    const { actions } = await api.listToolActions(ticket.ticket_id);
    setActions(actions);
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticket.ticket_id]);

  async function requestAction(rec: RecommendedAction) {
    setError(null);
    setBusy(rec.tool_name);
    try {
      const payload = buildDemoPayload(rec.tool_name, ticket);
      await api.requestToolAction({ ticket_id: ticket.ticket_id, tool_name: rec.tool_name, payload });
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to request action");
    } finally {
      setBusy(null);
    }
  }

  async function approve(actionId: string, decision: "approved" | "rejected") {
    setBusy(actionId);
    try {
      await api.approveToolAction(actionId, "agent_demo", decision, decision === "approved" ? "Reviewed and approved in demo UI" : "Rejected in demo UI");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Approval failed");
    } finally {
      setBusy(null);
    }
  }

  async function execute(actionId: string) {
    setBusy(actionId);
    try {
      await api.executeToolAction(actionId);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Execution failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="panel">
      <h3>Tool Actions (Approval-Gated)</h3>
      {error && <p className="error-text">{error}</p>}

      {recommended.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <p className="muted">AI-recommended actions from the latest draft:</p>
          {recommended.map((r) => (
            <div key={r.tool_name} style={{ marginBottom: 6 }}>
              <button className="secondary" disabled={busy === r.tool_name} onClick={() => requestAction(r)}>
                Request "{r.tool_name}"
              </button>
              <span className="muted" style={{ marginLeft: 8 }}>
                {r.reason}
              </span>
            </div>
          ))}
        </div>
      )}

      {actions.length === 0 ? (
        <p className="muted">No tool actions requested yet for this ticket.</p>
      ) : (
        actions.map((a) => (
          <div className="action-card" key={a.action_id}>
            <div>
              <strong>{a.tool_name}</strong> <span className="badge">{a.risk_level} risk</span>{" "}
              <span className="status">status: {a.status}</span>
            </div>
            <div className="muted">idempotency_key: {a.idempotency_key}</div>
            <div className="muted">payload: {JSON.stringify(a.payload)}</div>
            {a.execution_result && <div className="muted">result: {JSON.stringify(a.execution_result)}</div>}
            <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
              {a.status === "approval_required" && canApprove && (
                <>
                  <button className="primary" disabled={busy === a.action_id} onClick={() => approve(a.action_id, "approved")}>
                    Approve
                  </button>
                  <button className="danger" disabled={busy === a.action_id} onClick={() => approve(a.action_id, "rejected")}>
                    Reject
                  </button>
                </>
              )}
              {a.status === "approval_required" && !canApprove && (
                <span className="muted">Awaiting support_manager/admin approval.</span>
              )}
              {(a.status === "approved" || a.status === "requested") && (
                <button className="primary" disabled={busy === a.action_id} onClick={() => execute(a.action_id)}>
                  Execute
                </button>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

/** Fills in the demo payload fields the UI doesn't collect explicitly (order/tracking context, idempotency key). */
function buildDemoPayload(toolName: string, ticket: Ticket): Record<string, unknown> {
  const idempotency_key = `${ticket.ticket_id}-${toolName}-1`;
  switch (toolName) {
    case "create_replacement_order":
      return { order_id: ticket.order_id, sku: "UNKNOWN-SKU", reason: "Reported via support ticket", idempotency_key };
    case "start_refund_review":
      return { order_id: ticket.order_id, reason: "Reported via support ticket", amount: 0, idempotency_key };
    case "open_carrier_investigation":
      return { order_id: ticket.order_id, tracking_number: "UNKNOWN", reason: "Stale tracking reported", idempotency_key };
    case "escalate_to_human":
      return { ticket_id: ticket.ticket_id, reason: "Escalated per guardrail/triage policy", queue: "specialist", idempotency_key };
    default:
      return { idempotency_key };
  }
}
