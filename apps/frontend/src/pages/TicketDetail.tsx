import { useEffect, useState } from "react";
import { api, ApiClientError, type Customer, type DraftResponse, type Order, type Role, type Ticket, type TriageResponse } from "../api.js";
import { TracePanel } from "../components/TracePanel.js";
import { ToolActionPanel } from "../components/ToolActionPanel.js";
import { DraftLifecyclePanel } from "../components/DraftLifecyclePanel.js";

export function TicketDetail({ ticketId, role }: { ticketId: string; role: Role }) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [customer, setCustomer] = useState<Customer | undefined>();
  const [order, setOrder] = useState<Order | undefined>();
  const [triage, setTriage] = useState<TriageResponse | null>(null);
  const [draft, setDraft] = useState<DraftResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<"triage" | "draft" | null>(null);

  async function loadTicket() {
    const res = await api.getTicket(ticketId);
    setTicket(res.ticket);
    setCustomer(res.customer);
    setOrder(res.order);
  }

  useEffect(() => {
    setTriage(null);
    setDraft(null);
    setError(null);
    loadTicket();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId]);

  async function runTriage() {
    setLoading("triage");
    setError(null);
    try {
      const res = await api.triage(ticketId);
      setTriage(res);
      await loadTicket();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Triage failed");
    } finally {
      setLoading(null);
    }
  }

  async function runDraft() {
    setLoading("draft");
    setError(null);
    try {
      const res = await api.draftReply(ticketId);
      setDraft(res);
      const t = await api.getTicket(ticketId);
      setTicket(t.ticket);
      setTriage((prev) => ({
        ticket_id: ticketId,
        category: t.ticket.triage_category ?? prev?.category ?? "general",
        priority: t.ticket.triage_priority ?? prev?.priority ?? "medium",
        sentiment: t.ticket.triage_sentiment ?? prev?.sentiment ?? "neutral",
        should_escalate: !!t.ticket.triage_should_escalate,
        reason_summary: t.ticket.triage_reason_summary ?? prev?.reason_summary ?? "",
        run_id: prev?.run_id ?? res.run_id
      }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Draft generation failed");
    } finally {
      setLoading(null);
    }
  }

  if (!ticket) return <div className="detail-pane">Loading...</div>;

  return (
    <div className="detail-pane">
      <div className="panel">
        <h3>Ticket {ticket.ticket_id}</h3>
        <p>
          <strong>{ticket.subject}</strong>
        </p>
        <p>{ticket.body}</p>
        <p className="muted">
          channel: {ticket.channel} · created: {ticket.created_at} · status: {ticket.status}
        </p>
        {customer && (
          <p className="muted">
            customer: {customer.name} ({customer.tier}, {customer.verified ? "verified" : "NOT verified"})
          </p>
        )}
        {order && (
          <p className="muted">
            order: {order.order_id} · {order.status} · items: {order.items.map((i) => i.name).join(", ")} · return window
            until: {order.eligible_return_until ?? "n/a"}
          </p>
        )}
        {error && <p className="error-text">{error}</p>}
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button className="primary" disabled={loading !== null} onClick={runTriage}>
            {loading === "triage" ? "Running triage..." : "Run Triage"}
          </button>
          <button className="primary" disabled={loading !== null} onClick={runDraft}>
            {loading === "draft" ? "Generating draft..." : "Generate Draft Reply"}
          </button>
        </div>
      </div>

      {(triage || ticket.triage_category) && (
        <div className="panel">
          <h3>Triage Result</h3>
          <p>
            <span className="badge category">{triage?.category ?? ticket.triage_category}</span>{" "}
            <span className={`badge priority-${triage?.priority ?? ticket.triage_priority}`}>
              {triage?.priority ?? ticket.triage_priority}
            </span>{" "}
            <span className="badge">{triage?.sentiment ?? ticket.triage_sentiment ?? "unknown"}</span>{" "}
            {(triage?.should_escalate ?? ticket.triage_should_escalate) && <span className="badge escalate">ESCALATE</span>}
          </p>
          <p className="muted">{triage?.reason_summary ?? ticket.triage_reason_summary}</p>
          <TracePanel runId={triage?.run_id ?? null} />
        </div>
      )}

      {draft && (
        <div className="panel">
          <h3>Draft Reply</h3>
          <p>{draft.body}</p>
          <p>
            {draft.citations.length > 0 ? (
              draft.citations.map((c) => (
                <span className="citation-chip" key={c}>
                  {c}
                </span>
              ))
            ) : (
              <span className="muted">No citations — refused/escalated instead of guessing.</span>
            )}
          </p>
          <TracePanel runId={draft.run_id} />
          <DraftLifecyclePanel
            ticketId={ticketId}
            draft={draft}
            onUpdated={(status, body) => setDraft((prev) => (prev ? { ...prev, status, body } : prev))}
          />
        </div>
      )}

      <ToolActionPanel ticket={ticket} recommended={draft?.recommended_actions ?? []} role={role} />
    </div>
  );
}
