import { useState } from "react";
import { getRole, getToken, setRole, setToken, type Role } from "./api.js";
import { Login } from "./pages/Login.js";
import { TicketQueue } from "./pages/TicketQueue.js";
import { TicketDetail } from "./pages/TicketDetail.js";
import { EvalsPage } from "./pages/EvalsPage.js";
import { TracesPage } from "./pages/TracesPage.js";
import { DocumentsPage } from "./pages/DocumentsPage.js";

type View = "tickets" | "evals" | "traces" | "documents";

const ROLE_LABELS: Record<Role, string> = {
  support_agent: "Support Agent",
  support_manager: "Support Manager",
  admin: "Admin"
};

export default function App() {
  const [loggedIn, setLoggedIn] = useState(!!getToken());
  const [role, setRoleState] = useState<Role | null>(getRole());
  const [view, setView] = useState<View>("tickets");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

  if (!loggedIn || !role) {
    return (
      <div className="app-shell">
        <Login
          onLoggedIn={() => {
            setRoleState(getRole());
            setLoggedIn(true);
          }}
        />
      </div>
    );
  }

  const tabs: { key: View; label: string; visible: boolean }[] = [
    { key: "tickets", label: "Tickets", visible: true },
    { key: "evals", label: "Evals", visible: true },
    { key: "traces", label: "Traces", visible: true },
    { key: "documents", label: "Documents", visible: true }
  ];

  return (
    <div className="app-shell">
      <div className="topbar">
        <h1>TrustDesk — AI Support Operations</h1>
        <div className="nav-tabs">
          {tabs
            .filter((t) => t.visible)
            .map((t) => (
              <button key={t.key} className={view === t.key ? "active" : ""} onClick={() => setView(t.key)}>
                {t.label}
              </button>
            ))}
          <span className="badge" style={{ marginLeft: 8 }}>
            {ROLE_LABELS[role]}
          </span>
          <button
            className="secondary"
            onClick={() => {
              setToken(null);
              setRole(null);
              setLoggedIn(false);
              setRoleState(null);
            }}
          >
            Log out
          </button>
        </div>
      </div>

      {view === "tickets" && (
        <div className="main-layout">
          <TicketQueue selectedId={selectedTicketId} onSelect={setSelectedTicketId} />
          {selectedTicketId ? (
            <TicketDetail ticketId={selectedTicketId} role={role} />
          ) : (
            <div className="detail-pane muted">Select a ticket from the queue, or create a new one, to begin.</div>
          )}
        </div>
      )}
      {view === "evals" && <EvalsPage role={role} />}
      {view === "traces" && <TracesPage />}
      {view === "documents" && <DocumentsPage role={role} />}
    </div>
  );
}
