# Vendored upstream sources

These directories are git submodules (see `.gitmodules`). They are intentionally
empty in this distribution because the pinned WASM runtimes are large and
optional. To populate them:

    git submodule update --init --recursive

The server runs without them. They are used only by `npm run check:sources`
and the bundled-workload examples in the WASM lab.
