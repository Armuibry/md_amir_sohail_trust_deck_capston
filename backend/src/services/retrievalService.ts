import { getDb } from "../db/client.js";
import type { RetrievedDoc } from "../types/index.js";

/** Turns a free-text query into an FTS5 MATCH expression: tokens ORed together, non-alnum stripped. */
function buildMatchQuery(query: string): string {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1);
  if (tokens.length === 0) return '""';
  return tokens.map((t) => `${t}*`).join(" OR ");
}

function snippetAround(content: string, maxLen = 220): string {
  const bodyLines = content
    .split("\n")
    .filter((l) => l.trim() && !l.startsWith("#") && !/^(Doc ID|Version|Audience):/.test(l.trim()));
  const text = bodyLines.join(" ").trim();
  return text.length > maxLen ? `${text.slice(0, maxLen).trim()}...` : text;
}

export function searchKnowledgeBase(query: string, limit = 5): RetrievedDoc[] {
  const db = getDb();
  const matchExpr = buildMatchQuery(query);

  const rows = db
    .prepare(
      `SELECT f.doc_id AS doc_id, d.title AS title, d.content AS content, bm25(kb_fts) AS rank
       FROM kb_fts f
       JOIN knowledge_documents d ON d.doc_id = f.doc_id
       WHERE kb_fts MATCH ?
       ORDER BY rank
       LIMIT ?`
    )
    .all(matchExpr, limit) as { doc_id: string; title: string; content: string; rank: number }[];

  return rows.map((r) => ({
    doc_id: r.doc_id,
    title: r.title,
    snippet: snippetAround(r.content),
    // bm25() in SQLite is more negative = more relevant; invert to a positive 0..1-ish score for API consumers.
    score: Math.round((1 / (1 + Math.exp(r.rank))) * 1000) / 1000
  }));
}
