import { useState } from "react";
import { getToken, setToken } from "./api.js";
import { Login } from "./pages/Login.js";
import { TicketQueue } from "./pages/TicketQueue.js";
import { TicketDetail } from "./pages/TicketDetail.js";
import { EvalsPage } from "./pages/EvalsPage.js";

type View = "tickets" | "evals";

export default function App() {
  const [loggedIn, setLoggedIn] = useState(!!getToken());
  const [view, setView] = useState<View>("tickets");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

  if (!loggedIn) {
    return (
      <div className="app-shell">
        <Login onLoggedIn={() => setLoggedIn(true)} />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <div className="topbar">
        <h1>TrustDesk — AI Support Operations</h1>
        <div className="nav-tabs">
          <button className={view === "tickets" ? "active" : ""} onClick={() => setView("tickets")}>
            Tickets
          </button>
          <button className={view === "evals" ? "active" : ""} onClick={() => setView("evals")}>
            Evals
          </button>
          <button
            className="secondary"
            onClick={() => {
              setToken(null);
              setLoggedIn(false);
            }}
          >
            Log out
          </button>
        </div>
      </div>

      {view === "tickets" ? (
        <div className="main-layout">
          <TicketQueue selectedId={selectedTicketId} onSelect={setSelectedTicketId} />
          {selectedTicketId ? (
            <TicketDetail ticketId={selectedTicketId} />
          ) : (
            <div className="detail-pane muted">Select a ticket from the queue to begin.</div>
          )}
        </div>
      ) : (
        <EvalsPage />
      )}
    </div>
  );
}
