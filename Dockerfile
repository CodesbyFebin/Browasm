# syntax=docker/dockerfile:1
#
# Browasm — dependency-free. The image needs only Node 22.13+ to run.
# The z-ai CLI is optional: if you want the hosted LLM backend inside the
# container, install the SDK (see the comment below) and set BROWASM_ZAI=1.
#
# Build:  docker build -t browasm .
# Run:    docker run -p 127.0.0.1:4173:4173 -e BROWASM_ORIGINS=http://localhost:4173 -v browasm-data:/data browasm
#         The 127.0.0.1 prefix keeps the port on the host's loopback. To serve it on a network,
#         also set -e BROWASM_API_TOKEN=<long random string>: the API has no other auth.
# With z-ai (optional): pass -e BROWASM_ZAI=1 and install the CLI in the image.

FROM node:22-slim

# Browasm never installs npm dependencies, but keep the npm bin dir on PATH
# in case you layer the z-ai CLI on top of this image.
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4173
# Persist SQLite outside the app dir so it survives container restarts.
ENV BROWASM_DB=/data/browasm.db

WORKDIR /app

# Copy the source. .dockerignore excludes the local DB, node_modules and logs.
COPY . .

# Data volume for the SQLite database (and any vendored runtime state).
VOLUME ["/data"]

# Healthcheck: the server reports 200 on /api/health.
# The probe sends a Host from BROWASM_ORIGINS and the bearer token when one is set;
# a bare fetch to 127.0.0.1 answers 421 under a domain allowlist and 401 under a token.
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["node", "healthcheck.mjs"]

EXPOSE 4173

# start.mjs runs the Node version guard, then imports server.mjs.
CMD ["node", "start.mjs"]

# --- Optional: enable the z-ai SDK backend inside the container ----------------
# To use the hosted GLM backend, install the CLI in the image and rebuild:
#
#   RUN npm i -g z-ai-web-dev-sdk@0.0.18
#   ENV BROWASM_ZAI=1
#
# Pinned on purpose: the package ships the `z-ai` CLI this build shells out to, and an
# unpinned install would change the model backend without a code change. node:22-slim
# already includes npm, so no other package is needed.
#
# Then run with -e BROWASM_ZAI=1 (and optionally BROWASM_ZAI_MODEL / BROWASM_ZAI_SYSTEM).
