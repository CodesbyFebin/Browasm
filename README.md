# Browasm v2.1

Browasm is a local workspace for designing browser configurations, running WebAssembly examples, and planning workloads. It serves a browser UI and HTTP API from a single Node.js process, with projects, notes, bookmarks, chats, and receipts stored in SQLite.

## Quick start

Requires **Node.js 22.13 or later** and Git. Browasm has no npm dependencies or build step.

```bash
git clone https://github.com/CodesbyFebin/Browasm-WASM-Browser-Factory.git
cd Browasm-WASM-Browser-Factory
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). The startup banner shows the address, database path, and authentication mode. Use **Ctrl+K** or **Cmd+K** to jump to a view, project, or conversation.

### Try the workspace

| Goal | Where to start | What you get |
|---|---|---|
| Design a browser configuration | **Templates → Builder Studio** | 105 templates across 30 categories, including 50 linked flagship concepts. Save the configuration, add notes and bookmarks, and preview HTTPS pages in a sandboxed iframe. |
| Share a build | **Export & bundle** | JSON with the project ID, configuration, notes, bookmarks, component selections, and any attached source pins. Verify its SHA-256 in the browser before downloading. |
| Run WebAssembly | **WASM Lab** | Run signed 32-bit addition or multiplication in the browser. Benchmark addition against JavaScript or fetch the optional source kit to run three upstream modules. |
| Draft a workload | **Multi-VM Control → Kubernetes** | Record runtime, CPU, memory, replica count, and command. Preview or download Kubernetes deployment YAML. |
| Inspect changes | **Provenance → Tests & CI** | Review the receipt chain, verify its hashes, and run ten live diagnostics against the server. |
| Inspect the local app | **Full-stack lab → Analytics** | Call read-only API endpoints, browse whitelisted SQLite rows, review recent request metadata, and see SQL-derived activity summaries. |
| Record and verify | **Agent jobs → Releases** | Run fixed local checks and record a saved project's checksum and size. |
| Keep a local roster | **Team → Settings** | Store roster entries and workspace preferences in SQLite. |
| Discover WASM projects | **WASM resources** | 50 external links across four sections, sourced from [mbasso/awesome-wasm](https://github.com/mbasso/awesome-wasm) (CC0-1.0). |
| Try a prompt workflow | **Prompt Lab → Chat Workspace** | Render and save reusable prompts. Conversations and labeled replies persist in SQLite. Configure a local Ollama model to generate replies. |

## Upstream source kit

The source kit contains 12 Git submodules pinned to the uploaded archives' commits. Browasm records archive SHA-256 hashes in the [catalog](public/catalog.json). The source kit is optional for the basic workspace and built-in WASM exercise.

```bash
git submodule update --init --depth 1 --jobs 4
npm run check:sources
```

| Role | Pinned projects |
|---|---|
| Native WebAssembly runtimes | WasmEdge, Wasm Micro Runtime, Wasm3, Wasmer, Wasmtime |
| Browser runtimes and applications | Pyodide, v86, vim.wasm, WebVM |
| Application frameworks and build tools | go-app, Yew, wasm-bindgen |

Open **Components → Upstream source projects** to read local READMEs and find pinned build entry points and licenses. Select sources under **Builder Studio → Upstream sources** to include their commits and archive checksums in a project export. **WASM Lab → Upstream WebAssembly examples** runs the wasm-bindgen addition module plus Fibonacci modules from Wasm3 and Wasmer. Browasm checks each module against its catalog digest before serving it, and the browser executes it in its WebAssembly engine.

To build an upstream runtime or application, follow its own README and toolchain instructions. Initialize nested submodules when that project requires them.

## Real, simulated, and absent

| Capability | Status | Behavior |
|---|---|---|
| Storage, validation, receipts, and export checksums | Real | SQLite stores workspace data. The server parses request bodies before taking the SQLite write lock. Each successful API mutation commits its change and receipt together, and a receipt failure rolls back the write. Export checksums cover canonical JSON that includes the project ID. |
| WASM execution and timing | Real | The browser executes the built-in arithmetic modules and the optional pinned samples. Benchmark values are measured locally. |
| Kubernetes manifests | Real | Browasm generates deployment YAML from saved workloads. WASM and generic container plans explicitly mark the image placeholder in the YAML. Replace it before applying the manifest. Node and Python plans use their public images. |
| Bundled WASM workload lifecycle | Real | Select an arithmetic module for a WASM workload. Start, stop, and restart control execution on the Browasm server, with samples available in the workload view. |
| Other workload lifecycle | Recorded only | Start, stop, and restart write a status and receipt. |
| Component installation | Recorded only | Browasm stores a component selection for project exports. The app executes no component code. |
| Agent jobs, full-stack diagnostics, and analytics | Real | Jobs execute fixed Browasm checks. The lab exposes bounded read-only local data. Charts use live SQL results. |
| Releases and team roster | Real local records | Releases retain export checksums and sizes. Team entries retain email and role records. Hosting, deployment, invitations, and access management are absent. |
| Configured chat inference | Real | When the z-ai SDK CLI is available (primary), Browasm sends each turn to the hosted GLM model and persists the reply with model provenance. As a secondary option, a local Ollama model serves the same route on loopback. The active backend is disclosed at `/api/health`. |
| Default chat replies | Stub | When no backend is configured, Browasm returns deterministic text labeled as a stub. |
| Browser engine, native installers, general process or container execution, and cluster management | Absent | Browasm provides configurations, samples, and manifests. Full engine builds and deployment use external tools. |
| WebLLM inference, hosted multi-user accounts, VPN, wallets, and payments | Absent | Outside the current app's scope. |

Receipt verification identifies the first broken link in the local hash chain. Project checksums and receipts detect changes. They carry no signature, external timestamp, or third-party attestation.

## LLM inference backends

The chat route (`POST /api/chats/:id/messages`) resolves one backend at startup, in this order of
precedence. Whichever resolves first is active; the others are ignored. The active backend is disclosed
at `GET /api/health` (`inference.provider`) and stored on every assistant reply (`messages.provider`).

1. **z-ai SDK (primary, real hosted model).** When Bun and the `z-ai` CLI are on `PATH` and `BROWASM_ZAI=1`
   the server calls `z-ai chat` with your latest prompt and up to 12 prior turns. The provider
   chooses the model. Browasm records its reported name per reply when available. Keep the CLI's
   `.z-ai-config` in your home directory with restricted permissions. It contains the provider URL
   and credentials. The opt-in live check is `BROWASM_TEST_LIVE_ZAI=1 npm test`.

   ```bash
   BROWASM_ZAI=1 npm start
   # Optional overrides:
   BROWASM_ZAI=1 BROWASM_ZAI_SYSTEM="You are a concise assistant." npm start
   ```

2. **Local Ollama.** Used only when the z-ai backend is not configured. Start a local Ollama service with
   cloud features disabled, install a model, and name it when starting Browasm.

   ```bash
   # Terminal 1
   OLLAMA_NO_CLOUD=1 ollama serve
   # Terminal 2, after installing the model you want to use
   BROWASM_OLLAMA_MODEL='<installed-model>' npm start
   ```

   The Browasm server connects to `127.0.0.1:11434` by default. Set `BROWASM_OLLAMA_PORT` if your local
   service uses another port. The browser never sends the request directly to Ollama. See [Ollama's
   local-only setup](https://docs.ollama.com/faq#how-do-i-disable-ollama-cloud-features).

3. **None (labelled stub).** With no backend configured, the chat route returns a deterministic local
   reply that explicitly says it is not model output. The conversation and model choice are still
   persisted in SQLite, so the transcript is real; only the generation is simulated.

A provider failure returns an error without writing a partial conversation turn or falling back to a
stub — the receipt path is atomic, so a failed inference never leaves a dangling user message.

## Configuration and data

[.env.example](.env.example) lists the settings. Pass them as environment variables when starting Browasm.

| Variable | Default | Purpose |
|---|---|---|
| `HOST` | `127.0.0.1` | Listen address. Keep Browasm on loopback for local use. |
| `PORT` | `4173` | HTTP port. |
| `BROWASM_DB` | `browasm.db` beside the server | SQLite file to open. |
| `BROWASM_ORIGINS` | Loopback origins for the active port | Comma-separated allowlist for request hosts and write origins. |
| `BROWASM_API_TOKEN` | Unset | When set, every `/api/*` request requires `Authorization: Bearer <token>`. Use an API client in this mode because the browser UI has no token entry. |
| `BROWASM_ZAI` | Unset | `1` enables the z-ai SDK backend (requires the `z-ai` CLI). `0` forces it off even if the CLI is present. |
| `BROWASM_ZAI_SYSTEM` | Unset | Base system instruction prepended to every turn. |
| `BROWASM_ZAI_TIMEOUT_MS` | `60000` | Per-turn timeout, capped at 120000. |
| `BROWASM_OLLAMA_MODEL` | Unset | Enables the local Ollama backend (used only when z-ai is off). |
| `BROWASM_OLLAMA_PORT` | `11434` | Port for the local Ollama service. |

For an isolated local workspace, run `PORT=4180 BROWASM_DB=./demo.db npm start`. Browasm uses SQLite foreign keys to cascade project and chat deletions. Existing v0.2 and v0.3 databases are migrated in one transaction at startup, preserving project data and conversation message order. New exports use the `browasm/project-v3` format.

The server checks the Host header against its allowlist, validates supplied origins on writes, and accepts `application/json` bodies up to 64 KiB. Static routes serve a fixed set of app assets and catalog-defined source files. The iframe preview accepts HTTPS addresses without embedded credentials. Sites that block framing can be opened in a separate tab.

## API

This example creates a project with one source pin, then exports its bundle. Run it with the default local configuration.

```bash
base_url=http://127.0.0.1:4173
project_id=$(
  curl -fsS "$base_url/api/projects" \
    -H 'Content-Type: application/json' \
    --data '{"name":"My WASM build","template":"nova","theme":"dark","accent":"#72e6c4","sourceIds":["wasm-bindgen"]}' |
  node -pe 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).id'
)
curl -fsS "$base_url/api/projects/$project_id/export"
```

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health`, `/api/stats`, `/api/catalog` | Server status, workspace counts, and the catalog including source pins |
| GET, POST | `/api/projects` | List and create projects |
| GET, PUT, DELETE | `/api/projects/:id` | Read, update, and delete a project |
| GET | `/api/projects/:id/export` | Export a project and its checksum |
| GET, PUT | `/api/projects/:id/notes` | Read and write notes |
| GET, POST | `/api/projects/:id/bookmarks` | List and add bookmarks |
| DELETE | `/api/projects/:id/bookmarks/:bookmarkId` | Remove a bookmark |
| GET, POST | `/api/chats` | List and create conversations |
| GET, PUT, DELETE | `/api/chats/:id` | Read, update, and delete a conversation |
| GET, POST | `/api/chats/:id/messages` | List messages or submit a turn to the configured responder |
| GET, POST | `/api/presets` | List, create, or update prompt presets. Supply an ID to update. |
| DELETE | `/api/presets/:id` | Remove a preset |
| GET, POST | `/api/workloads` | List and create workloads |
| PUT, DELETE | `/api/workloads/:id` | Update and remove a workload |
| POST | `/api/workloads/:id/:action` | Simulate `start`, `stop`, or `restart` |
| GET | `/api/manifests` | Get generated Kubernetes YAML |
| GET | `/api/components` | List components and selection state |
| POST | `/api/components/:id/install` | Select a component |
| DELETE | `/api/components/:id` | Remove a component selection |
| GET | `/api/receipts`, `/api/receipts/verify` | List receipts and verify the chain |
| GET | `/api/selftest` | Run ten live diagnostics |
| GET, PUT | `/api/settings` | Theme, accent, and default model reference |

| GET | `/api/releases` | List checksummed local release records |
| POST | `/api/projects/:id/release` | Record a project export checksum and size |
| DELETE | `/api/releases/:id` | Remove a release record |
| GET | `/api/resources` | List 50 resource links and their source metadata |
| GET | `/api/logs` | List recent request metadata |
| GET | `/api/db/tables`, `/api/db/:table` | List allowed tables or read selected columns and a bounded row set |
| GET | `/api/analytics` | Query SQLite summaries |
| GET, POST | `/api/team` | List and create local roster records |
| PUT, DELETE | `/api/team/:id` | Edit or remove a roster record |
| GET | `/api/jobs` | List local job results |
| POST | `/api/jobs/:kind/run` | Run `selftest`, `receipts`, or `catalog` locally |

The three legacy `/api/extensions` paths still resolve to the canonical component routes. See [v2.1 audit fixes](FIXES.md).

See the [machine-readable spec](spec/browasm-spec.json) for the individual routes, database tables, and view definitions.

## Development and verification

| Command | What it does |
|---|---|
| `npm run dev` | Starts Browasm in watch mode. |
| `npm test` | Runs the fifteen smoke tests in [smoke.test.mjs](smoke.test.mjs). |
| `npm run check` | Checks syntax and spec consistency, then runs the smoke tests. |
| `npm run check:sources` | Checks submodule revisions, tracked checkout status, entry points, licenses, and the three WASM examples. |
| `node start.mjs --write-spec` | Regenerates the spec after route, schema, view, token, or catalog changes. |

The [CI workflow](.github/workflows/ci.yml) runs app checks on Node 22 and 24 and verifies the source kit in a separate job. With the server running locally, open **Tests & CI** or call `curl -fsS http://127.0.0.1:4173/api/selftest` for the live diagnostics.

### Audit fixes

| ID | Finding | Implemented fix |
|---|---|---|
| S1 | Origin check trusted the Host header | Configured host and origin allowlist |
| S2 | Configuration changes discarded note drafts | Project-scoped draft buffer survives rerenders and navigation |
| S3 | Unsupported Node versions produced unclear errors | Startup version guard and Node engine declaration |
| S4 | Startup and shutdown behavior was unclear | Startup banner, bind-error reporting, and SQLite shutdown handling |
| S5 | Routes accepted extra segments | Segment-count matching returns 404 for unmatched paths |
| S6 | Notes and bookmarks left the parent timestamp stale | Successful mutations advance the project timestamp |
| S7 | Flagships relied on fuzzy name matching | Explicit template IDs in the catalog |
| S8 | Theme and accent changes had no effect | Persisted theme and accent drive CSS |
| S9 | Tests relied on fixed ports and hid boot errors | Ephemeral ports, captured startup output, and awaited shutdown |
| S10 | Malformed stored configuration reached an unguarded parser | Guarded project reads and a version column |
| S11 | Content-type matching accepted prefixes, and HEAD requests failed | Exact JSON media-type parsing and HEAD handling |
| S12 | Catalog load failures left the loading screen visible | Error state with retry |
| S13 | Bookmark titles always copied the project name | Optional custom title |
| S14 | Navigation left focus behind | New views focus the heading and identify the active item with `aria-current` |
| S15 | Export integrity checks ignored the project identity | Stable key ordering and project ID in the checksum input |
| S16 | The project had no license file | MIT license for Browasm |
| S17 | Late responses could affect another screen or project | Asynchronous view updates check the active navigation or project |
| S18 | A write and its receipt could diverge if committed separately | The dispatcher parses the body first, then commits the synchronous handler and receipt in one transaction. A trigger test proves rollback. |
| S19 | Placeholder images could look ready to deploy | Generated YAML adds an explicit placeholder comment for WASM and generic containers. |
| A1 | The chat route had no real LLM backend wired to an SDK | The z-ai SDK CLI bridge (`zai-inference.mjs`) is the primary backend, with Ollama and a labelled stub as alternatives chosen at startup (a failed turn returns 502 and writes nothing rather than falling through); a live test proves the bridge. |

## Public documentation and discovery

Open `/docs` from the workspace for guides, a tutorial, and crawler configuration. The `/urls`
directory links all 24 public content pages and the operational audit at `/seo`. The 22 workspace
views still use the app’s hash navigation.

- `/llms.txt` lists the guides and catalogs. `/llms-full.txt` contains the public content,
  and `/llms.mdx/docs/<slug>/content.md` serves the same guide text as Markdown.
- `/catalog/reads.json`, `/catalog/intents.json`, and `/catalog/errors.json` describe the
  API, its write receipts, and its error cases without exposing workspace records.
- `/code/index.json` lists hashed, allowlisted source files. `/code/search.json?q=wasm`
  searches their text, and `/code/raw/<path>` serves only the files on that list.
- `/robots.txt` and `/sitemap.xml` are generated from the deployment settings.
  `/robots.ts` and `/sitemap.ts` expose the corresponding TypeScript-compatible source.

Crawling is disabled by default. To make the documentation indexable, configure
`BROWASM_PUBLIC_ORIGIN` as the canonical public HTTPS origin and include it in `BROWASM_ORIGINS`.
The operator still supplies TLS and authentication for the workspace. The workspace and API
receive `noindex`, and crawler directives are separate from access controls.
The SEO audit measures local page signals and selected internal links. Production field vitals,
Search Console indexing, and backlink coverage require their own data sources.

### GitHub Pages

Run `npm run build:pages` to generate `dist-pages/`. The default project URL is
`https://codesbyfebin.github.io/Browasm-WASM-Browser-Factory/`. Set `BROWASM_PAGES_URL` only
when publishing to a different URL. Enable GitHub Actions as the Pages source in the repository
settings. The Pages workflow publishes the generated directory on pushes to main.
Pages serves the documentation, API reference, source index, and browser-side SEO checks.
The live API, workspace, and SQLite require a separately hosted Browasm Node process.
The Pages copy of `/code/search.json` is a client-side search index. The public API reference
uses it to search in-browser. A project-level `robots.txt` is reference material on this
shared hostname. Crawlers use the root of the host. Submit the project sitemap separately.

## Deploy

Browasm is one process with no npm dependencies, so it deploys anywhere Node 22.13+ runs. The SQLite
file is the only state; persist it on a volume to survive restarts.

### Node (direct)

```bash
NODE_ENV=production HOST=0.0.0.0 PORT=4173 \
BROWASM_DB=/data/browasm.db \
BROWASM_ORIGINS=https://your-host \
node start.mjs
```

Set `BROWASM_ORIGINS` to the public origin callers will use. On a shared host, set `BROWASM_API_TOKEN`
to a long random secret and call the API with `Authorization: Bearer <token>`.

### Docker

A [Dockerfile](Dockerfile) is included. The image is `node:22-slim`, the database lives on a `/data`
volume, and a healthcheck hits `/api/health`.

```bash
docker build -t browasm .
docker run -d -p 127.0.0.1:4173:4173 \
  -e BROWASM_ORIGINS=http://localhost:4173 \
  -v browasm-data:/data \
  --name browasm browasm
```

To enable the hosted z-ai backend inside the container, install the `z-ai` CLI in the image (the
Dockerfile documents the pinned version), mount your private config with
`--mount type=bind,src=$HOME/.z-ai-config,dst=/app/.z-ai-config,readonly`, and set `BROWASM_ZAI=1`.
For a public deployment, put an authenticated reverse proxy in front of the container, set
`BROWASM_ORIGINS` to the public origin, and configure the API bearer token on the server and proxy.

### Considerations

- **No external assets**: the frontend ships as static ES modules; nothing is fetched from a CDN.
- **No build step**: no bundler, no transpilation. The image copies the source as-is.
- **Single instance**: SQLite is file-local. For more than one process, front it with a load balancer
  pinned to one writer, or move `BROWASM_DB` to a network filesystem with a single writer.
- **The vendored WASM runtimes are git submodules** (see `vendor/` and `.gitmodules`). They are not
  required to run the server; clone with `--recurse-submodules` only if you want the bundled-workload
  examples and the `npm run check:sources` verification.

## License

Browasm is [MIT licensed](LICENSE). Each pinned upstream project retains its own license.
