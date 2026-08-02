import { useState } from "react";
import { api, ApiClientError, setRole, setToken } from "../api.js";

const DEMO_LOGINS = [
  { label: "Support Agent", token: "trustdesk-demo-token", description: "Everyday workflow: triage, drafts, request actions, review/send drafts." },
  { label: "Support Manager", token: "trustdesk-demo-token-manager", description: "Everything an agent can do, plus approve/execute sensitive tool actions." },
  { label: "Admin", token: "trustdesk-demo-token-admin", description: "Everything a manager can do, plus run evals and ingest knowledge documents." }
];

export function Login({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [customToken, setCustomToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);

  async function loginWith(token: string) {
    setLoading(token);
    setError(null);
    try {
      const res = await api.login(token);
      setToken(res.token);
      setRole(res.role);
      onLoggedIn();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Login failed");
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="login-screen">
      <div className="login-box" style={{ width: 420 }}>
        <h2>TrustDesk</h2>
        <p className="muted">
          Demo login — pick a role. Each is a fixed demo token mapped server-side to a role (see{" "}
          <code>middleware/auth.ts</code>); the role is never client-claimed.
        </p>
        {DEMO_LOGINS.map((l) => (
          <div key={l.token} className="panel" style={{ margin: "10px 0", padding: 12 }}>
            <strong>{l.label}</strong>
            <p className="muted" style={{ margin: "4px 0 8px" }}>
              {l.description}
            </p>
            <button className="primary" disabled={loading !== null} onClick={() => loginWith(l.token)} style={{ width: "100%" }}>
              {loading === l.token ? "Signing in..." : `Sign in as ${l.label}`}
            </button>
          </div>
        ))}

        <details style={{ marginTop: 12 }}>
          <summary className="muted" style={{ cursor: "pointer" }}>
            Use a custom token
          </summary>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <input value={customToken} onChange={(e) => setCustomToken(e.target.value)} placeholder="Custom token" style={{ flex: 1 }} />
            <button className="secondary" disabled={loading !== null || !customToken} onClick={() => loginWith(customToken)}>
              Sign in
            </button>
          </div>
        </details>

        {error && <p className="error-text">{error}</p>}
      </div>
    </div>
  );
}
