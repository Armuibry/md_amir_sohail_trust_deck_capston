import { useState } from "react";
import { api, ApiClientError } from "../api.js";

interface DraftLike {
  draft_id: string;
  status: string;
  body: string;
}

export function DraftLifecyclePanel({
  ticketId,
  draft,
  onUpdated
}: {
  ticketId: string;
  draft: DraftLike;
  onUpdated: (status: string, body: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(draft.body);
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [feedbackReason, setFeedbackReason] = useState("");

  async function run(action: () => Promise<{ status: string; body: string }>) {
    setBusy(true);
    setError(null);
    try {
      const res = await action();
      onUpdated(res.status, res.body);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitFeedback(rating: 1 | 5) {
    try {
      await api.submitFeedback({ ticket_id: ticketId, draft_id: draft.draft_id, rating, reason: feedbackReason || undefined });
      setFeedbackSent(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to submit feedback");
    }
  }

  return (
    <div style={{ marginTop: 10, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
      <p className="muted">
        Draft status: <strong>{draft.status}</strong>
      </p>
      {error && <p className="error-text">{error}</p>}

      {!editing ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {["generated", "edited"].includes(draft.status) && (
            <>
              <button
                className="primary"
                disabled={busy}
                onClick={() => run(() => api.approveDraft(draft.draft_id, "reviewer_demo", "Reviewed in UI"))}
              >
                Approve
              </button>
              <button
                className="danger"
                disabled={busy}
                onClick={() => run(() => api.rejectDraft(draft.draft_id, "reviewer_demo", "Rejected in UI"))}
              >
                Reject
              </button>
              <button className="secondary" disabled={busy} onClick={() => setEditing(true)}>
                Edit
              </button>
            </>
          )}
          {draft.status === "approved" && (
            <button className="primary" disabled={busy} onClick={() => run(() => api.sendDraft(draft.draft_id))}>
              Send
            </button>
          )}
        </div>
      ) : (
        <div>
          <textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            rows={4}
            style={{ width: "100%", background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 6, padding: 8 }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                run(() => api.editDraft(draft.draft_id, editText)).then(() => setEditing(false))
              }
            >
              Save edit
            </button>
            <button className="secondary" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <div style={{ marginTop: 12 }}>
        <p className="muted">Rate this draft (feedback, Good-to-Have):</p>
        {feedbackSent ? (
          <span className="muted">Thanks for the feedback.</span>
        ) : (
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button className="secondary" onClick={() => submitFeedback(5)}>
              👍 Good
            </button>
            <button className="secondary" onClick={() => submitFeedback(1)}>
              👎 Needs work
            </button>
            <input
              value={feedbackReason}
              onChange={(e) => setFeedbackReason(e.target.value)}
              placeholder="optional comment"
              style={{ flex: 1 }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
