import { Router } from "express";
import { searchKnowledgeBase } from "../services/retrievalService.js";
import { listKnowledgeDocuments } from "../db/repository.js";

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
