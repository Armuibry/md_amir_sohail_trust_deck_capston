import { useEffect, useState } from "react";
import { api, type AgentRunTrace } from "../api.js";

export function TracePanel({ runId }: { runId: string | null }) {
  const [trace, setTrace] = useState<AgentRunTrace | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setTrace(null);
    setOpen(false);
  }, [runId]);

  async function load() {
    if (!runId) return;
    const t = await api.getTrace(runId);
    setTrace(t);
    setOpen(true);
  }

  if (!runId) return null;

  return (
    <div className="panel">
      <h3>Agent Run Trace</h3>
      {!open ? (
        <button className="secondary" onClick={load}>
          View trace ({runId})
        </button>
      ) : (
        <>
          <button className="secondary" onClick={() => setOpen(false)} style={{ marginBottom: 8 }}>
            Hide
          </button>
          <pre className="trace">{JSON.stringify(trace, null, 2)}</pre>
        </>
      )}
    </div>
  );
}
