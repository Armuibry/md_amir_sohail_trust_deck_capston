import { Router } from "express";
import { searchKnowledgeBase } from "../services/retrievalService.js";
import { listKnowledgeDocuments, upsertKnowledgeDocument } from "../db/repository.js";
import { ApiError } from "../middleware/errorHandler.js";
import { requireRole } from "../middleware/auth.js";

export const documentsRouter = Router();

documentsRouter.get("/search", (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q : "";
  const results = searchKnowledgeBase(q, 5);
  res.json({ query: q, results });
});

documentsRouter.get("/", (_req, res) => {
  const docs = listKnowledgeDocuments().map((d) => ({ doc_id: d.doc_id, title: d.title, version: d.version, audience: d.audience }));
  res.json({ documents: docs });
});

// Admin-only per API_CONTRACT.md's "Optional Roles" (admin manages knowledge-base ingestion).
documentsRouter.post("/ingest", requireRole("admin"), (req, res, next) => {
  try {
    const documents = req.body?.documents;
    if (!Array.isArray(documents) || documents.length === 0) {
      throw new ApiError(400, "validation_error", "body.documents must be a non-empty array");
    }
    const document_ids: string[] = [];
    for (const doc of documents) {
      if (!doc.doc_id || !doc.title || !doc.content) {
        throw new ApiError(400, "validation_error", "Each document requires doc_id, title, and content");
      }
      upsertKnowledgeDocument({
        doc_id: doc.doc_id,
        title: doc.title,
        content: doc.content,
        source_path: doc.source_path ?? `api-ingest/${doc.doc_id}`,
        version: doc.version ?? null,
        audience: doc.audience ?? null
      });
      document_ids.push(doc.doc_id);
    }
    res.status(201).json({ ingested: document_ids.length, document_ids });
  } catch (err) {
    next(err);
  }
});
