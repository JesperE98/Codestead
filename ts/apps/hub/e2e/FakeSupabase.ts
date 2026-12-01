import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

// A tiny stand-in for the Supabase project, for the end-to-end tests: the Auth requests the hub makes (a code by
// e-mail, which is always 123456, and signing out) and the documents table with put_document, which writes only if the
// revision is still the one read (supabase/migrations/20261130120000_documents.sql). Every request needs the anon key,
// and the table needs the session's token.

export const anonKey = "e2e-anon-key";
const accessToken = "e2e-access-token";
const userId = "0b5c6a1e-0000-4000-8000-000000000001";

interface Row {
  content: string;
  revision: number;
  updatedAt: string;
}

export class FakeSupabase {
  /** tool/name → row. */
  readonly rows = new Map<string, Row>();
  /** "METHOD path" of every request, in order. */
  readonly requests: string[] = [];
  readonly codesSent: string[] = [];
  private server: Server | null = null;
  url = "";

  /** Writes a row as another computer would. */
  set(tool: string, name: string, content: string): void {
    const key = `${tool}/${name}`;
    this.rows.set(key, { content, revision: (this.rows.get(key)?.revision ?? 0) + 1, updatedAt: new Date().toISOString() });
  }

  get(tool: string, name: string): string | null {
    return this.rows.get(`${tool}/${name}`)?.content ?? null;
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (d: string) => (body += d));
      req.on("end", () => {
        try {
          this.handle(req, res, body);
        } catch (e) {
          send(res, 500, { message: String(e) });
        }
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }

  private handle(req: IncomingMessage, res: ServerResponse, body: string): void {
    const url = new URL(req.url ?? "/", "http://localhost");
    this.requests.push(`${req.method} ${url.pathname}${url.search}`);
    if (req.headers.apikey !== anonKey) return send(res, 401, { message: "No API key found in request" });
    const json = body === "" ? {} : (JSON.parse(body) as Record<string, unknown>);
    const signedIn = req.headers.authorization === `Bearer ${accessToken}`;

    if (req.method === "POST" && url.pathname === "/auth/v1/otp") {
      this.codesSent.push(String(json.email));
      return send(res, 200, {});
    }
    if (req.method === "POST" && url.pathname === "/auth/v1/verify") {
      if (json.token !== "123456") return send(res, 403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" });
      return send(res, 200, {
        access_token: accessToken,
        refresh_token: "e2e-refresh-token",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: userId, email: json.email },
      });
    }
    if (req.method === "POST" && url.pathname === "/auth/v1/logout") return send(res, 204, null);
    if (!signedIn) return send(res, 401, { code: "PGRST301", message: "JWT expired" });

    if (req.method === "GET" && url.pathname === "/rest/v1/documents") {
      const eq = (p: string) => url.searchParams.get(p)?.replace(/^eq\./, "") ?? null;
      const tool = eq("tool"), name = eq("name");
      const columns = (url.searchParams.get("select") ?? "").split(",");
      const rows = [...this.rows.entries()]
        .filter(([key]) => key.startsWith(`${tool}/`) && (name === null || key === `${tool}/${name}`))
        .map(([key, r]) => {
          const all: Record<string, unknown> = { name: key.slice(key.indexOf("/") + 1), revision: r.revision, updated_at: r.updatedAt, content: r.content };
          return Object.fromEntries(columns.map((c) => [c, all[c]]));
        });
      return send(res, 200, rows);
    }
    if (req.method === "POST" && url.pathname === "/rest/v1/rpc/put_document") {
      const key = `${String(json.p_tool)}/${String(json.p_name)}`;
      const current = this.rows.get(key) ?? null;
      if ((current?.revision ?? null) !== json.p_expected)
        return send(res, 200, [{ ok: false, revision: current?.revision ?? null, updated_at: current?.updatedAt ?? null, content: current?.content ?? null }]);
      const row: Row = { content: String(json.p_content), revision: (current?.revision ?? 0) + 1, updatedAt: new Date().toISOString() };
      this.rows.set(key, row);
      return send(res, 200, [{ ok: true, revision: row.revision, updated_at: row.updatedAt, content: null }]);
    }
    send(res, 404, { message: `No ${req.method} ${url.pathname}` });
  }
}

function send(res: ServerResponse, status: number, json: unknown): void {
  if (json === null) {
    res.writeHead(status).end();
    return;
  }
  res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(json));
}
