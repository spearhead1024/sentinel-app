# Architecture notes — SENTINEL

These are the discussion-ready answers to the four architectural prompts in
the brief. The prototype reflects awareness of each; implementation beyond
the prototype scope is described as the production direction.

---

## 1. Offline operation

> "Branch connectivity is unreliable in some locations. How would you design
> for offline-first with eventual sync back to a central record?"

**Prototype already does this.** All reads and writes go through IndexedDB
via `idb`. There is no server round-trip at intake. A page refresh, a
flight-mode tablet, or a flaky satellite link does not lose work in progress.

**Production direction:**

| Concern | Design |
|---|---|
| Local store | IndexedDB (as today). Object stores: `clients`, `audit`, `meta`, plus an `outbox` for unsynced changes. |
| Mutation envelope | Every intake produces *(a)* a `clients` upsert and *(b)* an `audit` append. Both are pushed into the same `outbox` IndexedDB transaction so a partial write is impossible. |
| Sync worker | A Service Worker + Background Sync API drains the `outbox` to a `POST /assessments` endpoint. The server returns the canonical record (with a server-issued ULID); the client reconciles. |
| Conflict policy | Audit entries are append-only and timestamped — they merge by union; the server is authoritative on ordering by its receive timestamp. Client records use last-writer-wins keyed by `client_id`; but in practice intake is single-RM-single-client so concurrent edits are rare. |
| Identity at intake | OIDC token cached locally; intake records signed (HMAC) so the server can prove the assessor's identity even after lag. |
| PWA shell | `precache` the app shell + `rules.json` + Inter font. The CSV is replaced by an API call once a backend exists. |

**Why we did not register a Service Worker for the prototype:** ceremony
that adds little to a demo and a lot to debug surface area. The data layer is
already what makes offline work; the SW is the deployment story.

---

## 2. Regulatory change without redeployment

> "Risk classification thresholds change when the FCA updates its guidance
> or sanctions lists are amended. How would you architect the rules engine
> so a threshold change does not require a code deployment?"

**Prototype already does this.** Rules live in `/public/rules.json`,
validated against `rulesConfigSchema` at boot, then handed to a pure
`classify()` function. To change the income threshold or add a sanctioned
country: edit JSON, reload the app.

**Production direction:**

- **Single source of truth**: a versioned `rules` resource in the central
  service. Each rules version has an effective-from timestamp and a
  human-readable changelog.
- **Distribution**: clients fetch `/rules` on app start and on a periodic
  poll; the response is signed (server keypair) so a man-in-the-middle
  cannot inject a permissive ruleset.
- **Audit immutability**: every audit entry already records the
  `rulesVersion` that produced its `computedTier`. If thresholds change
  retroactively, a quarterly file review re-runs `classify()` with the
  *contemporary* rules version against the *contemporary* payload, not
  today's rules — that is the legally defensible posture.
- **No DSL, no `eval`**: rules are declarative JSON. New rule *shapes*
  (e.g. a new field) do require a code change to the `RulesConfig` type and
  the classifier — but new *values* (countries, thresholds, source-of-funds
  lists, even adding/removing boolean flags from the HIGH triggers) do not.

---

## 3. FCA record-keeping compliance

> "Electronic records in regulated firms require audit trails, access
> controls, and timestamped attestation. How would your data model support
> this?"

The data model is already shaped for this:

| Requirement | How |
|---|---|
| **Attributable** | Every `AuditEntry` records the `actor` (RM identity) and the `clientId`. In production this becomes the OIDC `sub`, not a free-text name. |
| **Contemporaneous** | `timestamp` is captured at the moment of write (`new Date().toISOString()`), in UTC. The intake form does not allow back-dating beyond the user's tablet clock — in production this is the server clock. |
| **Accurate** | `computedTier` and `reasons` are stored alongside the recorded `payload`. An auditor can prove that the tier matches the data points without re-running the engine — and if they do re-run it, the `rulesVersion` tells them which engine to use. |
| **Append-only** | The `audit` object store is written via `db.add()` (errors on existing key). The application UI has no surface to mutate or delete entries. |
| **Tamper-evident** (prod) | Each audit entry includes the SHA-256 of the previous entry for that `clientId` — a hash chain. A tampered entry breaks the chain and is detected at file review. |
| **Access control** (prod) | Server-side: every read/write is gated by the OIDC token. The audit list is filtered by branch / role. The full audit export is a compliance-officer-only endpoint with its own audit-of-the-auditor entry. |

The prototype intentionally writes a `CSV_INGESTED` audit row for every CSV
record on first load — so even the bootstrap is auditable.

---

## 4. Multi-branch scale (4 → 15)

> "Four branches today, fifteen next year. What changes architecturally,
> and what stays the same?"

**What stays the same:**

- The domain layer (`rules.ts`, `completeness.ts`, schemas, types) — this
  is a pure function over data and is unaffected by scale.
- The intake UI and the audit list UI — at 15 branches an individual RM
  still sees their own queue; an auditor still reviews per-branch.
- The data model (`ClientRecord`, `AuditEntry`).

**What changes:**

| At 4 branches (prototype) | At 15 branches (production) |
|---|---|
| IndexedDB on each tablet, no central store | IndexedDB on each tablet **plus** a central PostgreSQL with `clients`, `audit_log` (append-only), `rules_versions` |
| No auth — session picker | OIDC SSO; tablet enrolment with per-device certificate |
| Single-RM tablet | Multi-RM shared tablets at branch desks; sign-in per intake |
| CSV bootstrap | Initial-load API; ongoing two-way sync via Background Sync |
| One rules.json deployed with the app | Versioned `rules` API with signed payloads and effective-from windows |
| Per-tablet audit log | Server-side append-only audit log with hash-chain integrity; per-branch BI views |
| No rate limits | Server-side rate limits on intake POSTs per RM (defence against credential abuse) |
| No PII in transit | All API traffic over mTLS; PII encrypted at rest |

**Performance:** the SPA bundle does not get bigger with more branches —
the dataset does. The audit list virtualises rows beyond ~500; today's 46
rows do not need that. The rules engine remains O(1) per record.

**Operational:** 15 branches means tablet fleet management. Production
needs a kiosk-mode lockdown profile, an MDM rollout pipeline, and a
break-glass procedure for the day a tablet dies mid-intake (a competing RM
on a different device should not lose the assessment). The mutation
envelope + Background Sync design above handles that case — the work is
either in the local `outbox` or already on the server.

---

## What I deliberately did not build

- **No service worker registration** — the data layer is offline-capable;
  the SW is deployment polish.
- **No backend** — explicitly out of scope per the brief.
- **No OIDC / auth** — replaced by a session-pick screen. The data model
  treats `actor` as a free string so swapping in a real principal is
  isolated.
- **No CSV export** — `safeCsvCell` is in place for when the audit-list
  export is added (CSV-injection-safe).
- **No edit-record / delete-record UI** — audit entries are append-only by
  design. Editing is a separate, gated operation.
- **No tamper-evident hash chain** — described above; one-line `prevHash`
  field added to `AuditEntry` and 10 lines of code in `recordAudit`.
