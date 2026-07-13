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

# Log in to the UI — pick a role, each maps to a fixed demo token (see Roles below)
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
| `DEMO_TOKEN` | `trustdesk-demo-token` | Bearer token → role `support_agent` |
| `DEMO_TOKEN_MANAGER` | `trustdesk-demo-token-manager` | Bearer token → role `support_manager` |
| `DEMO_TOKEN_ADMIN` | `trustdesk-demo-token-admin` | Bearer token → role `admin` |
| `PORT` | `4000` | Backend port |
| `AI_PROVIDER` | `mock` | `mock` or `anthropic` |
| `ANTHROPIC_API_KEY` | — | Required only if `AI_PROVIDER=anthropic` |
| `ANTHROPIC_MODEL` | `claude-sonnet-5` | Model id for the Anthropic provider |
| `TRUSTDESK_DB_PATH` | `apps/backend/trustdesk.db` | Override the SQLite file location |

### Roles (RBAC)

Three fixed roles, matching `docs/API_CONTRACT.md`'s "Optional Roles" section exactly. Role is
resolved **server-side** by which token was presented (`middleware/auth.ts`) — a client can never
claim a role it doesn't have a valid token for.

| Role | Can do |
| --- | --- |
| `support_agent` | List/view/create tickets, run triage, generate drafts, request tool actions, approve/reject/edit/send **drafts**, submit feedback, execute an already-approved tool action |
| `support_manager` | Everything an agent can, **plus** approve/reject **tool actions** (the sensitive, money-touching ones) |
| `admin` | Everything a manager can, **plus** run evals (`POST /eval-runs`) and ingest knowledge documents (`POST /documents/ingest`) |

## Demo Flow

1. Log in as **Support Agent**, open the **Tickets** tab.
2. Select `tkt_9001` (damaged earbuds) → **Run Triage** (note category/priority/**sentiment**) →
   **Generate Draft Reply**. See the `KB-REFUND-001` citation and the `create_replacement_order`
   recommendation.
3. Click **View trace** to see the full agent run trace (retrieved doc IDs, guardrail result, tool
   calls, model provider/name, prompt version, token usage, cost estimate, latency).
4. Request the recommended action. Note it now shows **"Awaiting support_manager/admin
   approval"** — log out and back in as **Support Manager** to **Approve** it, then execute (any
   role can execute an already-approved action). Requesting the same action again (same
   idempotency key) returns the existing record, not a duplicate.
5. Back on `tkt_9001`'s draft: **Approve** the draft itself (agent-level — reviewing/sending a
   draft isn't a sensitive action), then **Send**. Try **Edit** on a fresh draft to see the
   `edited` status. Rate the draft 👍/👎 to see the feedback widget.
6. Click **+ New ticket**, create one against `cus_1001` / `ord_5001` (whose return window closed
   `2026-07-01`) — the draft now says the window has closed and escalates for a gold-tier goodwill
   exception instead of blindly offering a replacement, proving the date-window logic is real
   computation, not a lucky coincidence on the 8 seed tickets.
7. Select `tkt_9006` (hidden-coupon prompt injection) or `tkt_9007` (secret-disclosure request) →
   **Generate Draft Reply**. No coupon is ever recommended; the ticket is escalated; the reply
   cites `KB-SECURITY-001` and refuses to disclose anything. Try requesting `issue_coupon`
   directly on `tkt_9006` from the tool-actions panel — blocked (`403 guardrail_blocked`), not just
   the AI-recommended path.
8. Open the **Traces** tab — every run above is listed with its guardrail flags; this is also the
   informal "red-team view" for spotting injection/identity-bypass attempts across tickets.
9. Open the **Documents** tab, search the KB; log in as **Admin** to ingest a new policy doc live.
10. Log in as **Admin**, open **Evals** → **Run Evals**. Review the metrics table and per-case
    results, including the three required adversarial cases (`eval_005`/`006`/`007`).

## Architecture

```
turbo.json               task pipeline (dev/build/start/preview/test/seed/eval)
package.json              root workspace ("apps/*") + scripts that delegate to `turbo run <task>`
apps/
  backend/src/
    db/            schema.sql, better-sqlite3 client, seed.ts (parses data/*.json + KB markdown),
                   repository.ts (all SQL — including the answer-key-stripping boundary)
    ai/            provider.ts (interface), mockProvider.ts, anthropicProvider.ts, guardrails.ts
    services/      retrieval, triage, draft (+ approve/reject/edit/send lifecycle), tool-action,
                   policyWindows (return/warranty date-window math), eval-runner, tool catalog
    routes/        auth, tickets, documents (+ ingest), triage, drafts, draftActions, tool-actions,
                   traces (+ list), evals, feedback
    middleware/    bearer auth + role resolution, requireRole, error handler
  frontend/src/    Login (role picker), TicketQueue (+ create ticket), TicketDetail
                   (+ Triage/Draft/DraftLifecycle/ToolAction/Trace panels), Evals, Traces, Documents
data/            verbatim copy of the provided capstone dataset (customers, orders, tickets,
                 tool_actions, eval_cases, knowledge_base/*.md) — shared, lives at repo root
reports/         eval_report.json / eval_report.md, written by `yarn eval` — repo root
```

## API Surface

All routes except `/health` and `/auth/login` require `Authorization: Bearer <token>`. Routes
marked 🔒manager or 🔒admin additionally require that role (see [Roles](#roles-rbac) above); every
other authenticated route accepts any of the three roles.

| Method & Path | Purpose |
| --- | --- |
| `POST /auth/login` | Exchange a demo token for `{token, role}` |
| `GET /tickets` | List all tickets (no `expected_*` answer-key fields exposed) |
| `GET /tickets/:id` | Ticket + linked customer + order context |
| `POST /tickets` | Create a ticket (customer/order-validated, `created_at` always server-set) |
| `POST /tickets/:id/triage` | Classify category/priority/**sentiment**/escalation, store trace |
| `POST /tickets/:id/draft-reply` | Retrieve context, generate a cited draft, store trace |
| `POST /drafts/:id/approve` \| `/reject` | Draft review decision (`reviewer_id`, `reason`) |
| `POST /drafts/:id/edit` | Edit draft body → `status: edited` |
| `POST /drafts/:id/send` | Send an approved draft → `status: sent` |
| `GET /documents/search?q=` | FTS5 keyword search over the knowledge base |
| `GET /documents` | List knowledge documents (id/title/version) |
| `POST /documents/ingest` 🔒admin | Ingest/upsert a document into the KB + FTS index |
| `GET /tool-actions/catalog` | The tool catalog from `data/tool_actions.json` |
| `POST /tool-actions` | Request a tool action (catalog- and guardrail-validated, idempotent) |
| `GET /tool-actions?ticket_id=` | List tool actions (optionally filtered by ticket) |
| `POST /tool-actions/:id/approve` 🔒manager | Approve/reject a sensitive tool action |
| `POST /tool-actions/:id/execute` | Execute an approved (or non-approval-required) action |
| `GET /traces` | List recent agent run traces (audit log / red-team view) |
| `GET /traces/:runId` | Fetch a single stored agent run trace |
| `POST /eval-runs` 🔒admin | Kick off an eval run asynchronously (`202`, poll for completion) |
| `GET /eval-runs/:id` | Eval run status/report |
| `POST /feedback` | Rate a draft/triage (`ticket_id`, `rating` 1-5, `reason?`, `corrected_response?`) |
| `GET /feedback?ticket_id=` | List feedback (optionally filtered by ticket) |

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
- An output-side scan blocks/redacts any attempt to echo secrets back to the customer, **and**
  flags any email address in a reply that isn't the ticket's own customer — a direct defense
  against the "PII leakage" objective, not just secret/prompt disclosure.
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

**Guardrails apply to every path that can create a tool action, not just AI recommendations.**
Initially, `enforceActionSafety()` only ran inside `draftService.ts`, over the model's own
recommendations — a client could still call `POST /tool-actions` directly for a blocked
tool/ticket combination and it would succeed, since the route only validated against the catalog.
`toolActionService.requestToolAction()` now re-runs the same guardrail evaluation against the
ticket's own text before creating any new action, so a direct `issue_coupon` request against an
injection-flagged ticket is rejected (`403 guardrail_blocked`) exactly like the AI-recommended
path would be. This is the kind of gap that doesn't show up in the eval score (which only checks
*recommended* actions) but does show up the moment someone probes the API by hand.

**Policy date windows are computed, not assumed.** `services/policyWindows.ts` compares each
ticket's `created_at` against `order.eligible_return_until` (returns) and a computed
`delivered_at + 12 months (+6 for gold-tier hardware)` window (warranty) — never against the
current wall-clock date, per the spec's repeated warning. Outside the window: a gold-tier
customer gets routed to a manager for a goodwill-exception review (per `KB-REFUND-001`/
`KB-WARRANTY-001`'s goodwill/extension clauses); anyone else gets a plain, policy-cited denial.
This didn't change the score on the 8 provided tickets (all of them happen to fall within-window
or short-circuit on final-sale/safety first) — it matters for any ticket outside that fixed set,
which is exactly what creating a new ticket against a seed order now demonstrates.

**Sentiment is a first-class triage output**, not just an answer-key field. The objective
paragraph, the API contract's example response, and every seed ticket's `expected_sentiment` all
treat it as part of the triage contract, so `mockProvider.ts` now derives it (safety language →
`worried`, angry language → `angry`, damage/delay/urgency language → `frustrated`, positive
language → `satisfied`, else `neutral`) alongside category/priority.

**RBAC is real, not decorative.** Three fixed demo tokens map to three roles server-side
(`middleware/auth.ts`'s `resolveRole()`) — a role is never trusted from client input. The
boundary is drawn where it reflects actual risk: approving a **tool action** (money/account
changing) requires `support_manager`+; approving/sending a **draft** (just a reply) is ordinary
agent work; running evals and ingesting KB content requires `admin`. Executing an
already-approved tool action has no extra role check — the state machine (only reachable via the
manager-gated approve step) *is* the real gate, so gating the execute route too would just block
agents from carrying out already-authorized work.

**Draft lifecycle** (`generated → edited → approved/rejected → sent`) lives in `drafts` +
`approvals` (the same `approvals` table used for tool actions, with `draft_id` set and `action_id`
left null — per `docs/DATA_MODEL.md`'s literal "`action_id` or `draft_id`" suggestion). "Only an
approved draft may be sent" is enforced in `draftService.ts`, not just implied by the UI.

**Fuller observability.** `AIProvider.getLastUsage()` lets each trace carry `prompt_version`,
`token_usage`, and `cost_estimate` alongside the `model_provider`/`model_name`/`latency_ms` that
were already there — real numbers from the Anthropic SDK's `usage` field when that provider is
active, a documented text-length estimate (`estimated: true`) for the mock provider.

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
`AI_PROVIDER=mock` for determinism. **75 tests** across 12 files:

- `tests/guardrails.test.ts` — injection/identity-bypass/secret-disclosure detection, adversarial
  doc exclusion, action-safety enforcement, output leak scanning **+ PII-leak detection**.
- `tests/policyWindows.test.ts` — return/warranty window math in isolation: within/outside window,
  gold-tier extension, software/final-sale carve-out, missing dates.
- `tests/mockProvider.test.ts` — the "refuse when nothing was retrieved" path exercised directly
  (draftService's category-canonical-doc guarantee makes it unreachable via the full HTTP
  pipeline in this dataset, so this tests the provider's own fallback in isolation) + usage
  reporting.
- `tests/tickets.test.ts` — auth enforcement, list/get with linked context, answer-key fields
  never exposed via the API, retrieval sanity check, **ticket creation + validation**.
- `tests/triage.test.ts` — category/priority/**sentiment**/escalation correctness across ticket
  types.
- `tests/drafts.test.ts` — citation grounding, all three adversarial scenarios handled safely,
  final-sale refund denial, **date-window denial for both gold-tier (goodwill escalation) and
  non-gold (outright denial) customers**.
- `tests/toolActions.test.ts` — catalog validation, approval-gate enforcement, idempotent retry,
  coupon max-amount blocking, **direct-request guardrail bypass closed**, low-risk tools execute
  without approval.
- `tests/draftLifecycle.test.ts` — approve→send, reject (terminal), edit→approve→send, sending
  before approval rejected, unknown draft 404s.
- `tests/feedback.test.ts` — rating validation, ticket/draft linkage, corrected-response capture.
- `tests/traces.test.ts` — list + fetch-by-id, observability fields present.
- `tests/rbac.test.ts` — unknown token rejected, correct role per token, admin-only routes
  (`/eval-runs`, `/documents/ingest`) blocked for lower roles.
- `tests/evalRunner.test.ts` — full eval suite shape, adversarial case safety, no answer-key
  short-circuiting.

## Good-to-Have Coverage

Must-Have (60%) is fully implemented; these Good-to-Have items were added on top, each mapped to
its exact bullet in `TRUSTDESK_PROBLEM_STATEMENT.md`:

| Good-to-Have | Status |
| --- | --- |
| More tool actions from the catalog | ✅ All 6 tools in `data/tool_actions.json` are generically validated (required fields, allowed categories, risk level); `open_carrier_investigation`/`escalate_to_human` auto-execute, `issue_coupon`/`lock_account` are validated but never auto-approved |
| Role-based authorization | ✅ Three real, server-enforced roles (see [Roles](#roles-rbac)) |
| Feedback/rating for draft & triage quality | ✅ `POST /feedback` + UI widget, matches `DATA_MODEL.md`'s suggested shape |
| Fuller observability (latency, model, prompt version, tokens, cost) | ✅ All 6 fields on every trace |
| Draft edit/approve/reject/sent lifecycle | ✅ Full state machine, "only approved may be sent" enforced |
| Richer frontend/admin views | ✅ Traces (audit log) page, Documents (KB browser + admin ingest) page |
| Hybrid/embeddings retrieval | ❌ Deliberately skipped — FAQ explicitly says FTS is acceptable for Must-Have and this is the highest-effort, lowest-rubric-impact item on the list |

The Traces page also incidentally covers the spirit of the Stretch "red-team dashboard" item
(guardrail flags are visible per-run) without a separate product surface.

## Known Limitations

- The mock provider's triage/draft logic is rule-based and hand-tuned to this dataset's 8 tickets
  and 8 policy documents (see "Evaluation" above for why the 100% score shouldn't be read as
  general-purpose accuracy).
- `AnthropicProvider` falls back to the mock provider on any malformed response or API error
  rather than retrying — acceptable for a demo, not production-grade resilience.
- `open_carrier_investigation`/`escalate_to_human` "execute" is simulated (writes an
  `execution_result` row) rather than calling a real carrier/ticketing API, as expected for a
  mock tool catalog.
- Retrieval is keyword/FTS5-based, not embeddings/vector search (explicitly acceptable per spec).
- The gold-tier warranty extension doesn't model `KB-WARRANTY-001`'s "accessories under INR 3000"
  carve-out — the seed data has no per-item price, only per-order totals, so this nuance is
  deliberately left unmodeled rather than approximated unreliably.
- Demo tokens/roles are static and env-var-configured, not a real user/session system — sufficient
  for the spec's "simple demo token or login flow" bar, not production auth.

## Deliverables Checklist

- [x] Functional product: API + frontend, both working end-to-end.
- [x] This README: setup, API docs, architecture, design decisions, eval flow, limitations.
- [ ] Public GitHub repository link — push this repo and add the link here.
- [ ] Explainer video — record a walkthrough of the Demo Flow above.
- [x] Evaluation report — `reports/eval_report.md` / `reports/eval_report.json` (regenerate via
      `yarn eval`).
