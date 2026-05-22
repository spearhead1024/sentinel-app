# SENTINEL — Halcyon Capital Partners onboarding prototype

A tablet-optimised single-page application for client onboarding risk
assessment under FCA / MLR 2017 / SYSC. Prototype scope: static front-end,
CSV-driven, IndexedDB-backed, no server component.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # rules engine + completeness + CSV tests
npm run typecheck  # strict TS pass
npm run lint
npm run build      # production static bundle in dist/
```

## What this demonstrates

1. **Intake flow** (RM hot path) — `New assessment` tablet form that computes
   risk tier **live** as the RM enters data. The RM cannot override the tier;
   the rules engine is the source of truth.
2. **Rules-as-data engine** — `/public/rules.json` is loaded at boot,
   validated by Zod, and passed into a pure `classify()` function. A
   regulatory threshold change is a JSON edit, not a code deployment.
3. **Audit list with compliance findings** — auditor's view. Surfaces:
   - **Discrepancies** — records whose stored `risk_classification`
     disagrees with what the rules say (e.g. PEP recorded as LOW).
   - **Incomplete** — records missing RM attribution, ID-verification dates
     when APPROVED, HIGH-risk clients APPROVED without EDD, etc.
4. **Append-only audit trail** — every CSV ingest and every new intake
   creates an immutable `audit` entry in IndexedDB with: actor, ISO
   timestamp, payload, computed tier, reasons, rules version.
5. **Offline-first storage** — all data lives in IndexedDB; no backend
   round-trip required for any read or write.

## Architecture summary

| Layer | Files |
|---|---|
| Domain (pure, no I/O) | `src/domain/rules.ts`, `completeness.ts`, `types.ts`, `schemas.ts`, `csv.ts` |
| Persistence (IndexedDB) | `src/persistence/db.ts`, `audit.ts` |
| App state | `src/state/AppState.tsx` (reducer + context) |
| UI | `src/components/*` (CSS Modules per component) |

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the discussion-ready answers to
the offline / rules-versioning / audit-trail / multi-branch-scale prompts in
the brief.

## Security posture

- **TypeScript strict mode** + `noImplicitAny`, `noImplicitReturns`,
  `noFallthroughCasesInSwitch`.
- **Zod runtime validation** at every trust boundary (CSV ingest, form
  submit, `rules.json` load).
- **No `eval` / `new Function` / `innerHTML` / `dangerouslySetInnerHTML`** —
  enforced by ESLint `no-restricted-syntax`.
- **CSV-injection-safe encoder** (`safeCsvCell`) for any future export path.
- **`crypto.randomUUID()`** for audit and client IDs.
- **CSP-compatible build** — no inline scripts. Suitable for
  `Content-Security-Policy: default-src 'self'`.
- **Self-hosted Inter font** via `@fontsource/inter` — no third-party
  network requests at runtime.
- **Append-only audit log** — no UI surface modifies past entries.
- **Minimal dependencies** — `react`, `react-dom`, `papaparse`, `zod`,
  `react-hook-form`, `@hookform/resolvers`, `idb`, `@fontsource/inter`.

## Known dirty data in the bundled CSV

The brief states the CSV is intentionally not clean. Examples of regulatory
findings that the audit list surfaces on first run:

| Client | Issue |
|---|---|
| `CLT-005` | PEP=TRUE recorded as LOW |
| `CLT-017` | Russia + PEP recorded as LOW |
| `CLT-031` | Adverse-media=TRUE recorded as LOW |
| `CLT-012`, `CLT-027`, `CLT-042` | Missing relationship_manager |

These rows are not "cleaned up" — they are evidence of the existing
spreadsheet process failing, and surfacing them is the auditor's payoff.

## Resetting local state

The CSV is ingested once into IndexedDB on first run (idempotent — guarded
by a `meta` flag). To re-ingest, clear the `sentinel` IndexedDB database
from DevTools → Application → IndexedDB → Delete database.
