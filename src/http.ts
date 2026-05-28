import express, { type Request, type Response } from "express";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const DB_PATH =
  process.env.DB_PATH ?? path.resolve(process.cwd(), "data/db/docs.sqlite");
const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? "0.0.0.0";

const db = new DatabaseSync(DB_PATH, { readOnly: true });

const searchStmt = db.prepare(`
  SELECT path, title, url, category,
    snippet(docs, 5, '<<', '>>', '...', 12) AS snippet,
    bm25(docs) AS score
  FROM docs WHERE docs MATCH ? ORDER BY score LIMIT ?
`);
const getStmt = db.prepare(
  `SELECT path, title, url, page_id, category, content FROM docs WHERE path = ?`
);

function escapeFts(q: string): string {
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return '""';
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"`).join(" ");
}

type SearchRow = {
  path: string;
  title: string;
  url: string;
  category: string;
  snippet: string;
  score: number;
};
type PageRow = {
  path: string;
  title: string;
  url: string;
  page_id: string;
  category: string;
  content: string;
};

function buildServer(): Server {
  const server = new Server(
    { name: "freewheel-docs-mcp", version: "0.1.0" },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: "search_docs",
        description:
          "Full-text search FreeWheel Buyer Cloud documentation (FTS5, Porter stemmed). Returns matching pages with title, category, path and a snippet.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "Plain-text search query" },
            limit: {
              type: "integer",
              description: "Max results (1-50, default 10)",
              default: 10,
            },
          },
          required: ["query"],
        },
      },
      {
        name: "get_page",
        description:
          "Fetch the full markdown content of a documentation page by its `path` (as returned by search_docs).",
        inputSchema: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description:
                'Doc path, e.g. "Trafficking/Core-Objects/004-Advertisers.md"',
            },
          },
          required: ["path"],
        },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    if (name === "search_docs") {
      const q = String(args?.query ?? "").trim();
      if (!q) {
        return {
          content: [{ type: "text", text: "Empty query." }],
          isError: true,
        };
      }
      const limit = Math.max(
        1,
        Math.min(50, Number(args?.limit ?? 10) || 10)
      );
      const rows = searchStmt.all(escapeFts(q), limit) as SearchRow[];
      if (rows.length === 0) {
        return {
          content: [{ type: "text", text: `No matches for: ${q}` }],
        };
      }
      const text = rows
        .map(
          (r) =>
            `- **${r.title}** _[${r.category}]_\n  path: \`${r.path}\`\n  ${r.snippet}`
        )
        .join("\n\n");
      return { content: [{ type: "text", text }] };
    }
    if (name === "get_page") {
      const p = String(args?.path ?? "");
      const row = getStmt.get(p) as PageRow | undefined;
      if (!row) {
        return {
          content: [{ type: "text", text: `Page not found: ${p}` }],
          isError: true,
        };
      }
      return { content: [{ type: "text", text: row.content }] };
    }
    return {
      content: [{ type: "text", text: `Unknown tool: ${name}` }],
      isError: true,
    };
  });

  return server;
}

const app = express();
app.use(express.json({ limit: "10mb" }));

app.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({ ok: true });
});

app.all("/mcp", async (req: Request, res: Response) => {
  try {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    const server = buildServer();
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: (err as Error).message },
        id: null,
      });
    }
  }
});

app.listen(PORT, HOST, () => {
  console.log(`freewheel-docs-mcp listening on ${HOST}:${PORT}`);
  console.log(`  /health  -> {ok:true}`);
  console.log(`  /mcp     -> Streamable HTTP MCP`);
  console.log(`  DB       -> ${DB_PATH}`);
});
