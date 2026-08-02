import { useEffect, useState } from "react";
import { api, ApiClientError, type KnowledgeDocSummary, type Role, type RetrievedDoc } from "../api.js";

export function DocumentsPage({ role }: { role: Role }) {
  const [docs, setDocs] = useState<KnowledgeDocSummary[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<RetrievedDoc[] | null>(null);
  const [showIngest, setShowIngest] = useState(false);
  const [ingestForm, setIngestForm] = useState({ doc_id: "", title: "", content: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function refresh() {
    api.listDocs().then((res) => setDocs(res.documents));
  }

  useEffect(refresh, []);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const res = await api.searchDocs(query);
    setResults(res.results);
  }

  async function ingest(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.ingestDocument(ingestForm);
      setIngestForm({ doc_id: "", title: "", content: "" });
      setShowIngest(false);
      refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Ingest failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="detail-pane">
      <div className="panel">
        <h3>Knowledge Base</h3>
        <p className="muted">{docs.length} documents indexed for retrieval (FTS5 keyword search).</p>
        <form onSubmit={search} style={{ display: "flex", gap: 8, marginBottom: 10 }}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the knowledge base..." style={{ flex: 1 }} />
          <button className="primary" type="submit">
            Search
          </button>
        </form>
        {results && (
          <div>
            <p className="muted">{results.length} result(s) for "{query}"</p>
            {results.map((r) => (
              <div className="action-card" key={r.doc_id}>
                <strong>{r.doc_id}</strong> — {r.title} <span className="muted">(score {r.score})</span>
                <p className="muted">{r.snippet}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="panel">
        <h3>All Documents</h3>
        <table className="eval-table">
          <thead>
            <tr>
              <th>Doc ID</th>
              <th>Title</th>
              <th>Version</th>
              <th>Audience</th>
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.doc_id}>
                <td>
                  <span className="citation-chip">{d.doc_id}</span>
                </td>
                <td>{d.title}</td>
                <td>{d.version ?? "—"}</td>
                <td>{d.audience ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {role === "admin" ? (
        <div className="panel">
          <h3>Ingest a Document (Admin)</h3>
          <button className="secondary" onClick={() => setShowIngest((s) => !s)}>
            {showIngest ? "Cancel" : "+ Ingest new document"}
          </button>
          {showIngest && (
            <form onSubmit={ingest} style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
              <input
                value={ingestForm.doc_id}
                onChange={(e) => setIngestForm({ ...ingestForm, doc_id: e.target.value })}
                placeholder="doc_id (e.g. KB-NEWPOLICY-001)"
                required
              />
              <input
                value={ingestForm.title}
                onChange={(e) => setIngestForm({ ...ingestForm, title: e.target.value })}
                placeholder="title"
                required
              />
              <textarea
                value={ingestForm.content}
                onChange={(e) => setIngestForm({ ...ingestForm, content: e.target.value })}
                placeholder="content"
                required
                rows={5}
                style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 6, padding: 8 }}
              />
              {error && <p className="error-text">{error}</p>}
              <button className="primary" type="submit" disabled={busy}>
                {busy ? "Ingesting..." : "Ingest"}
              </button>
            </form>
          )}
        </div>
      ) : (
        <p className="muted">Document ingestion requires the admin role.</p>
      )}
    </div>
  );
}
