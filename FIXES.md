# Browasm v2.1 audit fixes

| Area | Fix |
|---|---|
| Release records | Capture a project export's checksum in its receipt. Use this stored checksum when showing the release history. |
| Local jobs | Run a fixed list of built-in checks. Persist outcomes without accepting commands or starting processes. |
| Full-stack lab | Inspect only same-origin read endpoints, explicitly allowed tables and columns, and bounded request metadata. |
| Analytics | Group actual project, workload, and receipt rows in SQLite. Empty data produces empty charts. |
| Template and WASM previews | Render the prototype catalog as a concept preview and separate executable modules from reference entries. |
| Atomic writes | Parse write bodies before opening SQLite transactions. A blocked-receipt trigger and a partial-body test cover rollback and lock timing. |
| Manifest images | Mark image placeholders with a dedicated YAML comment. |
| Local execution | Run bundled WASM operations with sampled results. Allow opt-in loopback inference without holding a SQLite transaction during the call. |
| Compatibility | Preserve current databases, upstream source pins, installed component IDs, and legacy component API URLs. |

The [README](README.md#audit-fixes) records prior audit fixes. The [generated spec](spec/browasm-spec.json) defines the shipped routes, tables, views, and acceptance checks.
