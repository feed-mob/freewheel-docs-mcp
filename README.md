# freewheel-docs-mcp

Streamable HTTP MCP server that exposes the FreeWheel Buyer Cloud documentation
as searchable text via a SQLite FTS5 index.

## Endpoints

| Path | Purpose |
|---|---|
| `GET /health` | Liveness probe — always 200 `{"ok":true}`, does not query the DB |
| `ALL /mcp` | Streamable HTTP MCP transport |

## MCP tools

- `search_docs(query, limit?)` — full-text search (Porter stemmed)
- `get_page(path)` — fetch full markdown of a page by its path

## Local development

```bash
# 1) Build the SQLite DB from local scraped/*.md (requires Python 3)
python3 scripts/build_db.py

# 2) Build TypeScript and start the server
npm install
npm run build
npm start
```

The server listens on `0.0.0.0:3000` by default (override with `HOST` / `PORT`).
The DB path can be overridden with `DB_PATH` (default `data/db/docs.sqlite`).

## Auth modes

Set `AUTH_MODE=none` (default for stage 1) to disable auth. Stage 2 adds
Google OAuth (`AUTH_MODE=oauth`) restricted to `@feedmob.com`.

## Docker

Two-stage build (`node:24-slim` → `node:24-slim` + curl + prod deps + dist + DB):

```bash
docker build -t freewheel-docs-mcp .
docker run -p 3000:3000 freewheel-docs-mcp
curl http://localhost:3000/health
```

The DB is baked into the image — do **not** mount `/app/data/db` as a volume.
