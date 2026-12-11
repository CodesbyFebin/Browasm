# Browasm — Browser Building Factory

Browasm is a local-first workspace for browser project configurations, WebAssembly experiments, workload planning, and prompt templates. It uses one Node.js server and one SQLite database.

## Run Browasm

Requires Node.js 22.13 or newer with built-in SQLite.

```bash
npm run check
npm start
# Open http://127.0.0.1:4173
```

Existing databases open in place. Browasm adds the chat table on startup. Existing projects can be edited and exported without adding a runtime plan.

## Workspace

- **Template library and flagship collection** cover 105 browser concepts in 30 categories. All 50 flagship entries link to their corresponding template. Explore descriptions, proposed features, layouts, and accents before opening a project in the builder.
- **Component catalog** contains 40 concepts from the Factory prototype. The catalog is a design reference.
- **Builder Studio and Saved builds** provide project editing, layouts, a sandboxed HTTPS iframe, notes, bookmarks, and JSON export. Sites with framing restrictions can be opened in a new tab.
- **Runtime control** lists project-linked workload plans, tests browser capability detection, and verifies the SHA-256 checksum of exported projects. The checksum detects content changes and carries no signature. Browser WASM, WebLLM, Ollama, and Kubernetes settings capture planning information.
- **WASM Lab** executes a compiled module with signed 32-bit addition and multiplication in the browser.
- **WebLLM Studio** includes eight model references and twelve prompt templates. The chat demo returns curated examples and stores transcripts in SQLite. It supports reopening, deleting, and exporting chats.

Browasm produces project configuration files. Native browser engines, component installation, live model inference, and deployment or orchestration are outside the scope of this release.

## HTTP API

| Method | Path | Function |
|---|---|---|
| GET | `/api/health` | Health and catalog counts |
| GET | `/api/catalog` | Full catalog |
| GET, POST | `/api/projects` | List and create projects |
| GET, PUT, DELETE | `/api/projects/:id` | Read, update, delete |
| GET | `/api/projects/:id/export` | Export configuration, notes, bookmarks, and checksum |
| GET, PUT | `/api/projects/:id/notes` | Read and save notes |
| GET, POST | `/api/projects/:id/bookmarks` | List and add bookmarks |
| DELETE | `/api/projects/:id/bookmarks/:bookmarkId` | Delete a bookmark |
| GET, POST | `/api/chats` | List chats or start one with `model`, `prompt`, and optional `template` |
| GET, POST, DELETE | `/api/chats/:id` | Read, append a demo turn with `prompt` and optional `template`, or delete |

A project configuration can include a `layout` of `Vertical`, `Tabs Top`, or `Floating`. The optional `runtime` object takes `kind` (`wasm`, `webllm`, or `ollama`), `target` (`local` or `kubernetes`), and integer `cpu`, `memory` (MiB), and `replicas` values.

## Local use

The server binds to `127.0.0.1` and stores projects and chats in `browasm.db` by default. Set `BROWASM_DB` to choose a different database. `BROWASM_API_TOKEN` enables bearer authentication for API clients. The browser UI has no token input. Keep this single-user application on a local interface.
