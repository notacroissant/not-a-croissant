# Asistente de NOT

Admin-only conversational assistant in the existing panel header. It uses the OpenAI Responses API with structured outputs, not a simulated chat. The server is the only API caller. No dependency was added. The main interaction is a message composer and conversation, with optional example prompts; mode/date/recipe selectors are no longer required.

## Conversational routing and context

`mode:auto` first interprets the message using a bounded structured planner (800 output tokens). The server validates its task and dates before accessing the relevant facts. Relative dates are grounded in a deterministic New York calendar, including Monday-based weeks and month boundaries. Unsupported or ambiguous requests receive a clarification, never an invented action. Production batch planning resolves explicitly named recipes/products against the actual catalog and asks when names are absent, unavailable or ambiguous. Existing explicit-mode requests remain supported for compatibility.

Follow-up messages carry only a parent run ID. The server reads at most eight completed ancestor turns, verifies the current administrator owns every one, rejects cycles/invalid IDs, and provides bounded conversational context to the model. Client-provided history is never trusted. Original questions and parent references are persisted along with results. Facts are recomputed each turn; old answers are explicitly historical. `/api/admin/assistant?id=...&thread=1` restores that bounded conversation. A new conversation clears the parent. Expense draft confirmation remains a separate form and API action; the canonical accounting request record determines whether a draft was posted, including after a reload. Older draft forms are not simultaneously actionable.

## Activation

Set `OPENAI_API_KEY` as a **server-only, sensitive** Vercel environment variable in the intended environment, then redeploy. Never use a `NEXT_PUBLIC_` name or put a key in chat, source control or browser storage. `OPENAI_MODEL` is optional and defaults to `gpt-4.1-mini`; any replacement must support Responses structured outputs. API billing is separate from ChatGPT. Configure a provider spending limit. An absent key produces a disabled state, not mock answers. No live provider test is possible without a valid configured key.

## Supported flow

- Query: server-generated cash-basis accounting totals and category breakdown for an explicit date range, at most 60 recent entry references, current payable balance and review counts. Incomplete data and unimported receipts always carry visible warnings. No claim of full bookkeeping completeness.
- Expense: the model prepares editable description, date, amount and category. The user chooses the actual payment account and confirms payment and duplicate review. Only that separate confirmation calls the existing authenticated accounting mutation. Its fixed request ID per generated draft preserves idempotency on retries and reloads. Unpaid bills use the existing payables flow.
- Production: uses the canonical kitchen classification and counts; separates review, pending, working and ready. Optional explicit product/recipe selection calculates whole batches and ingredients in code, without cross-unit assumptions. Does not infer recipe/product mappings, consume inventory, change order status or add missing fillings.

## Boundaries

Only allowlisted facts reach the provider: no customer contacts, receipt links, auth tokens, bank credentials or full raw documents. Questions and existing descriptions are still user/business data and are treated as untrusted context. Answers and citations are schema-checked; citations can only reference facts provided by the server. This cannot guarantee semantic accuracy of every generated sentence: users see the exact underlying facts and deterministic warnings. Output is rendered as plain React text, not HTML or executable Markdown.

No provider calls on page load. A conversational turn makes at most two bounded provider calls (planner plus answer); clarification may finish after one. Each call has a 40-second timeout, with 800 planner and 1,800 answer output tokens. The route allows 120 seconds. Quotas are Firestore transactional and fail closed: 5 turns per admin/minute and 100 reserved provider calls per New York day. A conversational turn reserves two slots even if clarification only uses one. Both stages retain their usage and provider response metadata. Requests are reserved before inference; retries with the same user/request ID do not call the provider again. Failures require an explicit new request. Old/pending results never imply completion.

Runs live in `businessAssistantRuns`, denied by default Firestore rules. They retain user, timestamp, model, provider response ID, usage, bounded raw output and validated result. Currency cost is null because model/account pricing is not inferred; token usage is retained for reconciliation. Results are accessible only to the originating admin through `/api/admin/assistant?id=...`, and reopening `/app/admin?assistant=...` restores them. `store:false` disables provider response storage, not all provider retention policies. Results are historical snapshots; no auto-refresh can silently change an answer. No shared/public history or autonomous messages/payments.

## Validation

Unit tests cover authorization, incomplete input/data, fact sanitization, citations, draft validation, production scaling, and exclusion of unconfirmed/already-started units. Provider-contract tests use synthetic data. Before activation, run a small live query, compare its fact cards to the ledger, and test a draft without confirming a real expense. No production financial records should be created just to test the assistant.

References: https://developers.openai.com/api/docs/guides/structured-outputs and https://developers.openai.com/api/docs/models/gpt-4.1-mini
