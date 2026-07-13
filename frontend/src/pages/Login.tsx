import { useState } from "react";
import { api, ApiClientError, setToken } from "../api.js";

export function Login({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [token, setTokenInput] = useState("trustdesk-demo-token");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await api.login(token);
      setToken(res.token);
      onLoggedIn();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-screen">
      <form className="login-box" onSubmit={handleSubmit}>
        <h2>TrustDesk</h2>
        <p className="muted">Support agent demo login. Use the demo token below (or your configured DEMO_TOKEN).</p>
        <input value={token} onChange={(e) => setTokenInput(e.target.value)} placeholder="Demo token" />
        {error && <p className="error-text">{error}</p>}
        <button className="primary" type="submit" disabled={loading} style={{ width: "100%" }}>
          {loading ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </div>
  );
}
