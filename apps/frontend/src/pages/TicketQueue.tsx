import { useEffect, useState } from "react";
import { api, ApiClientError, type Ticket } from "../api.js";

export function TicketQueue({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string) => void }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ customer_id: "cus_1001", order_id: "ord_5001", channel: "email", subject: "", body: "" });
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  function refresh() {
    api.listTickets().then((res) => setTickets(res.tickets));
  }

  useEffect(refresh, []);

  async function createTicket(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await api.createTicket({
        customer_id: form.customer_id,
        order_id: form.order_id || undefined,
        channel: form.channel,
        subject: form.subject,
        body: form.body
      });
      refresh();
      onSelect(res.ticket.ticket_id);
      setShowForm(false);
      setForm({ ...form, subject: "", body: "" });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create ticket");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="ticket-list">
      <div style={{ padding: 12, borderBottom: "1px solid var(--border)" }}>
        <button className="secondary" style={{ width: "100%" }} onClick={() => setShowForm((s) => !s)}>
          {showForm ? "Cancel" : "+ New ticket"}
        </button>
        {showForm && (
          <form onSubmit={createTicket} style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
            <input
              value={form.customer_id}
              onChange={(e) => setForm({ ...form, customer_id: e.target.value })}
              placeholder="customer_id (e.g. cus_1001)"
            />
            <input
              value={form.order_id}
              onChange={(e) => setForm({ ...form, order_id: e.target.value })}
              placeholder="order_id (optional)"
            />
            <input value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} placeholder="channel" />
            <input
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              placeholder="subject"
              required
            />
            <textarea
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              placeholder="body"
              required
              rows={3}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 6, padding: 8 }}
            />
            {error && <p className="error-text">{error}</p>}
            <button className="primary" type="submit" disabled={creating}>
              {creating ? "Creating..." : "Create"}
            </button>
          </form>
        )}
      </div>
      {tickets.map((t) => (
        <div key={t.ticket_id} className={`ticket-row ${t.ticket_id === selectedId ? "selected" : ""}`} onClick={() => onSelect(t.ticket_id)}>
          <div className="subject">{t.subject}</div>
          <div className="meta">
            <span>{t.ticket_id}</span>
            {t.triage_category && <span className="badge category">{t.triage_category}</span>}
            {t.triage_priority && <span className={`badge priority-${t.triage_priority}`}>{t.triage_priority}</span>}
            {t.triage_should_escalate && <span className="badge escalate">escalate</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
