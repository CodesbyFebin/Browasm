# ◈ Browasm — Browser Building Factory
Local-first, dependency-free full-stack factory for designing and exporting browser project configurations. **Browasm is not a new browser engine.**

## Quick start
Requires **Node.js 22.13+** (built-in SQLite).
```bash
npm run check
npm start
# Open http://127.0.0.1:4173
```

## Working features
- 105 imported browser design specifications across 30 categories, including 50 flagged premium concepts.
- Search, filter, choose, and customize browser templates in a responsive dashboard.
- SQLite-backed project CRUD, per-project notes and HTTPS-only bookmarks.
- Sandboxed HTTPS iframe preview (some websites disallow embedding).
- JSON export including config, notes, bookmarks and SHA-256 integrity checksum (not a signature).
- Real WebAssembly addition computation.
- Built-in Node HTTP API, security headers, input validation, request limits, optional bearer token.
- Automated Node.js CI on 22 and 24.

## HTTP API
| Method | Path | Function |
|---|---|---|
| GET | /api/health | Health and counts |
| GET | /api/catalog | Full catalog |
| GET, POST | /api/projects | List and create |
| GET, PUT, DELETE | /api/projects/:id | Read, update, delete |
| GET | /api/projects/:id/export | Export with checksum |
| GET, PUT | /api/projects/:id/notes | Read and update notes |
| GET, POST | /api/projects/:id/bookmarks | List and create bookmarks |
| DELETE | /api/projects/:id/bookmarks/:bookmarkId | Delete bookmark |

## Security and deployment
The server binds to **127.0.0.1** and stores data in **browasm.db** by default. This version is for **local development**, not public multi-tenant hosting. Set BROWASM_DB to change the path or BROWASM_API_TOKEN for bearer-authenticated API clients. The included browser UI does not have a login flow or token input. If enabling token auth, use a client that sends the Authorization header. Never expose this directly as a public multi-user service.

## Not yet implemented
Native Chromium/CEF shell, downloadable browser installers, production cloud deployment, multi-user identity, plugin permissions and isolation, real VPN, trading, wallets, payments, live AI agent orchestration, individual flagship integrations and secure hosted build workers. Do not describe template mock UI as live external integrations.

This repository's base templates are reconstructed from the imported source catalog; the original premium React prototypes and enriched descriptions are preserved in the downloadable full source package from the Browasm development conversation.
