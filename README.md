# Browasm — unified runtime

One local app that merges the three Browasm prototypes and the audited factory server into a single
dependency-free Node application: template design, a real WebAssembly lab, a workload control plane,
hash-chained provenance, and an LLM workspace — all persisted in SQLite, all served from one process.

**Browasm is not a browser engine.** It designs and exports browser configurations, and it says so on
every screen that could be mistaken for one.

```bash
# Node 22.13 or newer (built-in node:sqlite)
npm start          # http://127.0.0.1:4173
npm run dev        # same, with --watch
npm test           # node --test
npm run check      # syntax check + tests
```

There is nothing to install: no dependencies, no build step, no bundler. `public/` is served as-is.

## What is in the merge

| Area | Views | Came from |
|---|---|---|
| Factory | Dashboard, Template library, Flagship 50, Builder studio, WASM lab, Component store, Export & bundle | Wasm Browser Factory (dashboard, 105 templates, compare, builder, VM lab, store, export) + the audited `server.mjs` for storage and validation |
| Runtime | Multi-VM control, Kubernetes, Provenance, Tests & CI | Browasm V0 Runtime Control (workloads, cluster view, receipts, test panel, run guide) |
| AI | Chat workspace, Model library, Prompt lab | WebLLM Platform (chat, model library, benchmarks, prompt lab) |
| Help | Run guide | all three, rewritten for this build |

The three prototypes were React single-file artefacts driven by local state. Here every one of those
functions is backed by a real HTTP API and SQLite, in vanilla ES modules, with no React or Tailwind.

## Upstream source kit

Browasm pins the exact upstream Git revisions identified by the twelve WebAssembly ZIPs.
The source trees live under `vendor/` as Git submodules. The catalog records each archive's
SHA-256 and file count. Upstream licenses stay with the source trees.

```bash
git submodule update --init --depth 1 --jobs 4
npm run check:sources
```

- The Component Store lists all twelve source projects. Open a local README, build entry point,
  pinned upstream tree, or license.
- In Builder Studio, attach upstream sources to a project. A project export includes their
  commits and archive checksums in the canonical export checksum.
- The WASM Lab runs the pinned wasm-bindgen addition module and Fibonacci modules from Wasm3
  and Wasmer. Their bytes are checked against the source catalog before serving. They run in the
  browser's WebAssembly engine.
- Native runtimes, complete browser guest applications, and framework builds use their upstream
  toolchains. Run those builds separately following each source's README. Initialize nested
  submodules only when an upstream build requires them.

The source check verifies every pin, a clean tracked checkout, the documented entry points and
licenses, and the three module results. The usual Browasm tests can run before fetching submodules.

## Real, simulated, and absent

Stated plainly, because the prototypes blurred this line and the merge does not.

| Area | Status | Meaning |
|---|---|---|
| Storage, validation, receipts, checksums | **real** | SQLite writes, canonical JSON hashing, chain verification, browser-side checksum recomputation |
| WASM execution and benchmark | **real** | The browser compiles and runs a 41-byte module; the throughput numbers are measured |
| Kubernetes manifests | **real** | Deployment YAML generated from your workload rows. WASM and generic container plans include an image placeholder to replace before applying the manifest. |
| Workload start / stop | **simulated** | Status is stored and receipted; no process or container starts |
| Component installation | **simulated** | SQLite records whether a component is selected. Components require their own implementation. |
| Chat replies | **stub** | Deterministic local text that states it is not model output |
| WebLLM weights, WebGPU inference | **absent** | Not bundled, no inference path in this build |
| Browser engine, installers, VPN, wallets | **absent** | Out of scope: this app designs configurations and records state |

The chat route is honest by construction: the reply begins "Local stub responder. No language model is
loaded…". Replacing it means wiring the browser WebLLM runtime into `POST /api/chats/:id/messages`.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | status and counts |
| GET | `/api/stats` | telemetry, chain state, catalog size |
| GET | `/api/catalog` | templates, flagships, extensions, models, presets |
| GET, POST | `/api/projects` | list and create builds |
| GET, PUT, DELETE | `/api/projects/:id` | read, update, delete |
| GET | `/api/projects/:id/export` | bundle with canonical checksum |
| GET, PUT | `/api/projects/:id/notes` | notes |
| GET, POST | `/api/projects/:id/bookmarks` | bookmarks |
| DELETE | `/api/projects/:id/bookmarks/:bookmarkId` | remove a bookmark |
| GET, POST | `/api/chats` | conversations |
| GET, PUT, DELETE | `/api/chats/:id` | conversation detail |
| GET, POST | `/api/chats/:id/messages` | messages and stub reply |
| GET, POST | `/api/presets` | list and create prompt presets, or update one by supplying its id |
| DELETE | `/api/presets/:id` | remove a preset |
| GET, POST | `/api/workloads` | workload registry |
| PUT, DELETE | `/api/workloads/:id` | update or remove |
| POST | `/api/workloads/:id/:action` | `start`, `stop`, `restart` |
| GET | `/api/manifests` | generated deployment YAML |
| GET | `/api/extensions` | component catalog with install state |
| POST | `/api/extensions/:id/install` | install |
| DELETE | `/api/extensions/:id` | remove |
| GET | `/api/receipts` | recent receipts and chain state |
| GET | `/api/receipts/verify` | recompute the chain |
| GET | `/api/selftest` | nine live assertions |
| GET, PUT | `/api/settings` | theme, accent, default model |

## Security and deployment

Binds to **127.0.0.1** and stores data in `browasm.db`. Local development only, not multi-tenant hosting.

- **Host allowlist.** Every request's `Host` must match `BROWASM_ORIGINS` (default
  `http://127.0.0.1:PORT`, `http://localhost:PORT`, `http://[::1]:PORT`) or it gets a 421. This is what
  stops a DNS-rebinding page from reaching the API, and it is covered by a test.
- **Origin check** on every non-GET request, against the same allowlist.
- **Exact content type** (`application/json`), 64 KB body cap, 400/413/415/422 with usable messages.
- **Optional bearer token** via `BROWASM_API_TOKEN`, compared in constant time. The UI has no token
  input; use it with a client that sets the header.
- **Static whitelist** of four files, so there is no path traversal surface.
- CSP, `nosniff`, `no-referrer`, COOP, CORP, `Permissions-Policy`, `frame-ancestors 'none'`.
- The preview iframe is sandboxed without `allow-same-origin`; only https URLs are accepted, and
  embedded credentials are rejected.

## Data model

`projects`, `project_notes`, `project_bookmarks`, `chats`, `messages`, `workloads`, `extensions`,
`presets`, `receipts`, `settings` — all created on first run, with foreign keys on and cascade delete
covered by a test.

Each successful API mutation commits its domain changes and receipt in one SQLite transaction. The
receipt hash is `sha256(canonical({action, subject, payload, prev, created}))`. Verification recomputes
the chain in order and returns the first broken sequence. Checksums and receipts provide integrity
checks for local data. They carry no external signature or timestamp.

On startup, v0.2 and v0.3 databases gain the new columns and tables in one transaction. Projects,
notes, bookmarks, and the order of existing chat messages are preserved. New project exports use
`browasm/project-v3` and include the project id in the canonical checksum.

## Audit fixes carried in

The original factory server was audited first; this build ships the fixes rather than the defects.

| ID | Finding | Status here |
|---|---|---|
| S1 | Origin check trusted the `Host` header (DNS rebinding) | explicit allowlist, 421 on unknown Host, tested |
| S2 | Config changes wiped unsaved notes | dirty flag plus a buffer that survives re-render and navigation |
| S3 | No Node version guard, cryptic failure on Node 20 | `start.mjs` guard with a readable message, `.nvmrc`, engines |
| S4 | Unhandled listen error, silent start, no shutdown | `server.on('error')`, startup banner, SIGINT/SIGTERM close the DB |
| S5 | Routes accepted trailing segments | segment-count route table, `/export/:x` and `/notes/:x` now 404 |
| S6 | Note and bookmark writes did not bump `updated` | every write touches the project; self-test asserts it |
| S7 | Flagships matched to templates by fuzzy name | explicit `template` id per flagship in the catalog |
| S8 | Theme and accent changed nothing | real theme toggle, accent drives CSS custom properties |
| S9 | Tests used fixed ports and hid boot errors | port 0, startup line parsed, stderr captured, exit awaited |
| S10 | Unguarded `JSON.parse` of stored config | guarded, 500 with a message; config version column |
| S11 | Prefix content-type match, HEAD 404s | exact match, HEAD served for static and API |
| S12 | Catalog failure left "Loading…" forever | boot error panel with retry |
| S13 | Bookmarks inherited the project name | optional title field |
| S14 | View changes moved neither focus nor screen reader | `h1` focus on navigation, `aria-current` on nav |
| S15 | Checksum unbound to a project, key-order dependent | canonical JSON, project id included, verifiable in the browser |
| S16 | No LICENSE | MIT |
| S17 | Delayed saves or navigation could affect another screen or project | asynchronous responses check the active view and project before updating the workspace |

## Tests

Seven tests in `smoke.test.mjs`, plus nine assertions exposed at `/api/selftest` and in the Tests & CI
view. CI runs both on Node 22 and 24.

The suite covers CRUD, validation boundaries, the checksum (recomputed independently), receipt chain
verification and tamper detection, the Host allowlist, origin rejection, exact content types, 413, 405,
trailing segments, workloads and generated manifests, extensions, chats, the stub disclaimer, and the
token gate.

`npm run check` also checks the generated blueprint for drift. Run `node start.mjs --write-spec` after
changing the route table, schema, UI views, theme tokens, or catalog. The specification is available
at `spec/browasm-spec.json`.

## Not implemented

Native Chromium or CEF shell, installers, real container execution, a live cluster, VPN, wallets,
payments, multi-user identity, hosted build workers, bundled model weights, and per-template detailed
specifications (the catalog holds a name, category and tagline per concept).

## License

MIT. See `LICENSE`.
