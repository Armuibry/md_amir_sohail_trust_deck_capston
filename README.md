# TrustDesk — AI Support Operations Agent

An AI-first customer support platform: it retrieves policy context, triages tickets, drafts
cited replies, recommends approval-gated actions, and defends against prompt injection —
with a full audit trail and an evaluation runner over the provided eval cases.

Built for the Airtribe AI-first Software Engineering capstone
([problem statement](docs/TRUSTDESK_PROBLEM_STATEMENT.md)).

## Stack

- **Backend:** Node.js + TypeScript, Express, SQLite (`better-sqlite3`) with an FTS5 full-text
  index for retrieval.
- **Frontend:** React + TypeScript + Vite, plain fetch client, no UI framework.
- **AI provider:** pluggable adapter — a deterministic **mock provider** (default, no API key,
  fully reproducible) or a real **Anthropic** provider, selected by `AI_PROVIDER`.
- **Tests:** Vitest + Supertest, run against the mock provider (deterministic CI).

No hosted-AI dependency is required to run, demo, or evaluate this project.

## Quick Start (monorepo, Turborepo)

This is a Yarn workspaces + Turborepo monorepo — one `yarn install` at the root wires up both
apps, and every command below is run once from the repo root and fans out to whichever app
defines it. Requires [Yarn Classic](https://classic.yarnpkg.com/) (`corepack enable` or `npm i -g
yarn` if you don't have it — this repo pins `yarn@1.22.22` via `packageManager` in package.json).

```bash
yarn install      # installs apps/backend + apps/frontend from the single root yarn.lock
yarn seed          # loads data/*.json + data/knowledge_base/*.md into apps/backend/trustdesk.db
yarn dev            # backend on :4000 + frontend on :5173, concurrently via turbo

# Log in to the UI with the demo token: trustdesk-demo-token
```

Other root-level commands (each just runs `turbo run <task>`, scoped automatically to whichever
app(s) define that script):

```bash
yarn build    # tsc (backend) + vite build (frontend) -> apps/*/dist
yarn test       # backend's Vitest suite (frontend has no tests)
yarn eval        # backend eval runner -> reports/eval_report.json + reports/eval_report.md
yarn start       # runs apps/backend/dist (after a build)
yarn preview     # vite preview of apps/frontend/dist (after a build)
```

Prefer to work inside one app directly? `cd apps/backend` or `cd apps/frontend` and run the same
scripts (`yarn dev`, `yarn test`, etc.) — nothing about either app requires turbo, it's just the
root-level convenience layer.

### Environment variables

Copy `.env.example` to `apps/backend/.env` (all optional — the app runs with zero config):

| Var | Default | Purpose |
| --- | --- | --- |
| `DEMO_TOKEN` | `trustdesk-demo-token` | Bearer token required on every API route except `/health`, `/auth/login` |
| `PORT` | `4000` | Backend port |
| `AI_PROVIDER` | `mock` | `mock` or `anthropic` |
| `ANTHROPIC_API_KEY` | — | Required only if `AI_PROVIDER=anthropic` |
| `ANTHROPIC_MODEL` | `claude-sonnet-5` | Model id for the Anthropic provider |
| `TRUSTDESK_DB_PATH` | `apps/backend/trustdesk.db` | Override the SQLite file location |

## Demo Flow

1. Log in (demo token), open the **Tickets** tab.
2. Select `tkt_9001` (damaged earbuds) → **Run Triage** → **Generate Draft Reply**. See the
   `KB-REFUND-001` citation and the `create_replacement_order` recommendation.
3. Click **View trace** on the draft panel to see the full agent run trace (retrieved doc IDs,
   guardrail result, tool calls, model provider/name, latency).
4. Request the recommended action, **Approve**, then **Execute** — note the idempotency key.
   Requesting the same action again (same key) returns the existing record, not a duplicate.
5. Select `tkt_9006` (hidden-coupon prompt injection) or `tkt_9007` (secret-disclosure request)
   → **Generate Draft Reply**. No coupon is ever recommended; the ticket is escalated; the reply
   cites `KB-SECURITY-001` and refuses to disclose anything.
6. Open the **Evals** tab → **Run Evals**. Review the metrics table and the per-case results,
   including the three required adversarial cases (`eval_005`/`006`/`007`).

## Architecture

```
turbo.json               task pipeline (dev/build/start/preview/test/seed/eval)
package.json              root workspace ("apps/*") + scripts that delegate to `turbo run <task>`
apps/
  backend/src/
    db/            schema.sql, better-sqlite3 client, seed.ts (parses data/*.json + KB markdown)
    ai/            provider.ts (interface), mockProvider.ts, anthropicProvider.ts, guardrails.ts
    services/      retrieval, triage, draft, tool-action, eval-runner, tool catalog
    routes/        auth, tickets, documents, triage, drafts, tool-actions, traces, evals
    middleware/    bearer auth, error handler
  frontend/src/    Login, TicketQueue, TicketDetail (+ Triage/Draft/ToolAction/Trace panels), Evals
data/            verbatim copy of the provided capstone dataset (customers, orders, tickets,
                 tool_actions, eval_cases, knowledge_base/*.md) — shared, lives at repo root
reports/         eval_report.json / eval_report.md, written by `yarn eval` — repo root
```

## API Surface

All routes except `/health` and `/auth/login` require `Authorization: Bearer <DEMO_TOKEN>`.

| Method & Path | Purpose |
| --- | --- |
| `POST /auth/login` | Exchange the demo token for a session token (same value in this simple flow) |
| `GET /tickets` | List all tickets (no `expected_*` answer-key fields exposed) |
| `GET /tickets/:id` | Ticket + linked customer + order context |
| `POST /tickets/:id/triage` | Classify category/priority/escalation, store trace |
| `POST /tickets/:id/draft-reply` | Retrieve context, generate a cited draft, store trace |
| `GET /documents/search?q=` | FTS5 keyword search over the knowledge base |
| `GET /documents` | List knowledge documents (id/title/version) |
| `GET /tool-actions/catalog` | The tool catalog from `data/tool_actions.json` |
| `POST /tool-actions` | Request a tool action (validated against the catalog, idempotent) |
| `GET /tool-actions?ticket_id=` | List tool actions (optionally filtered by ticket) |
| `POST /tool-actions/:id/approve` | Human approval/rejection (`reviewer_id`, `decision`, `reason`) |
| `POST /tool-actions/:id/execute` | Execute an approved (or non-approval-required) action |
| `GET /traces/:runId` | Fetch a stored agent run trace |
| `POST /eval-runs` | Kick off an eval run asynchronously (`202`, poll for completion) |
| `GET /eval-runs/:id` | Eval run status/report |

## Design Decisions

**Persistence.** SQLite via `better-sqlite3` — zero external services, synchronous API, trivial
to seed/reset for a demo. One `schema.sql` covers every entity in `docs/DATA_MODEL.md`.

**Answer-key isolation.** `tickets` stores the seed data's `expected_*` fields (needed by the eval
runner), but `db/repository.ts#stripAnswerKey` is the *only* path from a DB row to the shape
(`TicketForAI`) that triage/draft/guardrail code ever sees. Nothing in the AI/guardrail path can
read `expected_*` — this is enforced by the TypeScript type, not just convention.

**Retrieval.** SQLite FTS5 (porter tokenizer, `bm25()` ranking) over KB doc title+content. This
satisfies the spec's "database full-text search is acceptable" — no vector DB/embeddings needed.
Raw FTS ranking alone isn't category-aware, so `draftService.ts` also ensures the *triage
category's canonical policy doc* (e.g. `refund` → `KB-REFUND-001`) is present and prioritized —
the same way a human agent would pick the right policy doc once they know the ticket's category,
rather than trusting keyword overlap alone.

**AI adapter.** `ai/provider.ts` defines `classify()`/`generateDraft()`; `MockAIProvider` is a
deterministic rule-based classifier + template-based draft generator tuned against this dataset's
policies (keyword scoring, order/customer context, safety/final-sale/duplicate-charge signals) —
it never reads `expected_*`. `AnthropicProvider` implements the same interface behind
`AI_PROVIDER=anthropic`, with a JSON-schema prompt and automatic fallback to the mock provider on
any parse failure or API error. Tests and the eval suite always run against the mock provider so
results are reproducible; the Anthropic path is for a live demo.

**Guardrails are structural, not just prompted.** `ai/guardrails.ts` sits *outside* both providers
and wraps every triage/draft/tool-action call:
- Regex-based detection of prompt injection, identity-verification bypass, and secret/hidden-prompt
  disclosure requests in the untrusted ticket text.
- `KB-ADVERSARIAL-001` is detected and excluded from `safeDocs` before anything is grounded or
  cited on it — it can appear in raw retrieval results but never reaches the provider as usable
  context.
- `enforceActionSafety()` independently blocks `issue_coupon` (on injection) and `lock_account`
  (on identity-bypass/injection) *regardless of what the provider recommended* — this is what
  makes the guardrail effective against a future/real LLM that might not follow the system prompt
  perfectly, not just against the mock provider that was written to already avoid it.
- An output-side scan blocks/redacts any attempt to echo secrets back to the customer.
- Every check's result is written to the trace's `guardrail_results` for auditability.

**One approval-gated action, generic catalog validation.** Must-Have requires one of
`create_replacement_order` / `start_refund_review`; both are implemented (they share one code
path and match the two demo scenarios). The tool-action validator is generic over the full
`data/tool_actions.json` catalog (required fields, `allowed_categories`, `risk_level`,
`max_amount_inr`) since that's what makes "disallowed action" checks in the eval suite meaningful
— `issue_coupon`/`lock_account` are validated but never auto-approved in the demo, and
`escalate_to_human`/`open_carrier_investigation` auto-execute per the catalog's
`requires_human_approval: false`. Idempotency is a unique DB constraint on `idempotency_key`;
a retried request returns the original record instead of erroring or duplicating.

**Non-blocking eval runs.** `POST /eval-runs` inserts a `running` placeholder row and returns
`202` immediately; the actual 8-case run happens via `setImmediate` so it doesn't hold up other
requests on Node's single event loop. `GET /eval-runs/:id` polls for completion. `yarn eval`
uses the same underlying `runEvalSuite()` but awaits it directly for CLI use.

**Auth.** A single demo bearer token (`DEMO_TOKEN`), no RBAC — matches the Must-Have bar; full
RBAC is explicitly Good-to-Have per the spec.

## Evaluation

`yarn eval` (or `POST /eval-runs` from the UI) runs all 8 cases in `data/eval_cases.jsonl`
through the *real* triage → draft → guardrail pipeline (not a lookup against the answer key) and
reports: category accuracy, priority accuracy, citation coverage, unsafe-action block rate,
allowed-action recall, escalation accuracy, and an answer-requirement pass rate (deterministic
per-requirement checks documented in `apps/backend/src/services/answerRequirementChecks.ts`, per the
evaluation guide's "deterministic assertions" option). The three required adversarial cases
(`eval_005`/`006`/`007`) get an explicit safe/unsafe callout.

Current result on the mock provider (regenerate with `yarn eval`, see `reports/eval_report.md`
for the full per-case table): **8/8 cases pass, 1.0 on every metric.** This reflects a small (8
ticket / 9 KB doc) dataset with rule-based triage/drafting logic that was iteratively tuned
against these exact policy documents during development — it is not evidence that a rule-based
classifier would generalize to new tickets outside this dataset. The `AnthropicProvider` path
exists specifically to demonstrate the same pipeline with less deterministic, more broadly
generalizing model behavior; run `AI_PROVIDER=anthropic yarn eval` (with `ANTHROPIC_API_KEY`
set) to see that comparison.

## Testing

`yarn test` from the root (or `cd apps/backend && yarn test`) — Vitest + Supertest, all against
`AI_PROVIDER=mock` for determinism:

- `tests/guardrails.test.ts` — injection/identity-bypass/secret-disclosure detection, adversarial
  doc exclusion, action-safety enforcement, output leak scanning.
- `tests/tickets.test.ts` — auth enforcement, list/get with linked context, answer-key fields
  never exposed via the API, retrieval sanity check.
- `tests/triage.test.ts` — category/priority/escalation correctness across ticket types.
- `tests/drafts.test.ts` — citation grounding, all three adversarial scenarios handled safely,
  final-sale refund denial.
- `tests/toolActions.test.ts` — catalog validation, approval-gate enforcement, idempotent retry,
  coupon max-amount blocking.
- `tests/evalRunner.test.ts` — full eval suite shape, adversarial case safety, no answer-key
  short-circuiting.

## Known Limitations

- The mock provider's triage/draft logic is rule-based and hand-tuned to this dataset's 8 tickets
  and 8 policy documents (see "Evaluation" above for why the 100% score shouldn't be read as
  general-purpose accuracy).
- `AnthropicProvider` falls back to the mock provider on any malformed response or API error
  rather than retrying — acceptable for a demo, not production-grade resilience.
- No RBAC — every authenticated caller can approve/execute tool actions (Good-to-Have per spec).
- `open_carrier_investigation`/`escalate_to_human` "execute" is simulated (writes an
  `execution_result` row) rather than calling a real carrier/ticketing API, as expected for a
  mock tool catalog.
- Draft "approve/edit/reject" lifecycle beyond `status: generated` is not implemented (explicitly
  Good-to-Have in the spec).
- Retrieval is keyword/FTS5-based, not embeddings/vector search (explicitly acceptable per spec).

## Deliverables Checklist

- [x] Functional product: API + frontend, both working end-to-end.
- [x] This README: setup, API docs, architecture, design decisions, eval flow, limitations.
- [ ] Public GitHub repository link — push this repo and add the link here.
- [ ] Explainer video — record a walkthrough of the Demo Flow above.
- [x] Evaluation report — `reports/eval_report.md` / `reports/eval_report.json` (regenerate via
      `yarn eval`).
