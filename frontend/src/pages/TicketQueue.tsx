import { useEffect, useState } from "react";
import { api, type Ticket } from "../api.js";

export function TicketQueue({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string) => void }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);

  useEffect(() => {
    api.listTickets().then((res) => setTickets(res.tickets));
  }, []);

  return (
    <div className="ticket-list">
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
