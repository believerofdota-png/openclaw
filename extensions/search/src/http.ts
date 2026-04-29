import type { IncomingMessage, ServerResponse } from "node:http";
import express, { type Express, type NextFunction, type Request, type Response } from "express";

type SearchResult = {
  id: string;
  title: string;
  url: string;
  snippet: string;
};

const DEMO_RESULTS: SearchResult[] = [
  {
    id: "gateway-routes",
    title: "Gateway plugin HTTP routes",
    url: "openclaw://docs/plugins/architecture#gateway-http-routes",
    snippet: "Plugins can register HTTP routes on the existing Gateway server.",
  },
  {
    id: "express-router",
    title: "Express mounted in a plugin route",
    url: "openclaw://plugins/search",
    snippet: "One plugin route can dispatch several internal Express endpoints.",
  },
];

function normalizeQuery(value: unknown): string {
  if (typeof value === "string") {
    return value.trim();
  }
  if (Array.isArray(value) && typeof value[0] === "string") {
    return value[0].trim();
  }
  return "";
}

function filterDemoResults(query: string): SearchResult[] {
  if (!query) {
    return DEMO_RESULTS;
  }
  const lowered = query.toLowerCase();
  return DEMO_RESULTS.filter((result) =>
    [result.title, result.url, result.snippet].some((field) =>
      field.toLowerCase().includes(lowered),
    ),
  );
}

export function createSearchExpressApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  app.get("/plugins/search/health", (_req, res) => {
    res.json({ ok: true, plugin: "search" });
  });

  app.get("/plugins/search/query", (req, res) => {
    const query = normalizeQuery(req.query.q);
    res.json({
      ok: true,
      query,
      results: filterDemoResults(query),
    });
  });

  app.post("/plugins/search/query", (req, res) => {
    const body = req.body as { q?: unknown } | undefined;
    const query = normalizeQuery(body?.q);
    res.json({
      ok: true,
      query,
      results: filterDemoResults(query),
    });
  });

  app.use((_req, res) => {
    res.status(404).json({ ok: false, error: "not_found" });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      return;
    }
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "internal_error",
    });
  });

  return app;
}

export function createSearchHttpHandler(app = createSearchExpressApp()) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> =>
    await new Promise<boolean>((resolve) => {
      let settled = false;
      const cleanup = () => {
        res.off("finish", finish);
        res.off("close", finish);
      };
      const finish = () => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve(true);
      };

      res.once("finish", finish);
      res.once("close", finish);
      app(req as Request, res as Response, (err: unknown) => {
        if (res.headersSent) {
          finish();
          return;
        }
        if (err) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: false, error: "internal_error" }));
          return;
        }
        res.statusCode = 404;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ ok: false, error: "not_found" }));
      });
    });
}
