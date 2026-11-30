import type { PutResult, RemoteFile, RemoteInfo, SyncBackend } from "../SyncBackend.js";
import { SupabaseError, type SupabaseHttp } from "./SupabaseHttp.js";

// The synced files in Supabase: the student's rows of the documents table (row level security shows only their own)
// and put_document, which writes only if the revision is still the one read (supabase/migrations).

export class SupabaseBackend implements SyncBackend {
  /**
   * @param accessToken The signed-in student's access token, fresh (Account in the hub refreshes it).
   * @param device A name for this computer, saved with each write.
   */
  constructor(
    private readonly http: SupabaseHttp,
    private readonly accessToken: () => Promise<string>,
    private readonly device: string | null = null,
  ) {}

  async list(tool: string): Promise<RemoteInfo[]> {
    const rows = await this.select(`select=name,revision,updated_at&tool=eq.${encodeURIComponent(tool)}`);
    return rows.map(info);
  }

  async get(tool: string, name: string): Promise<RemoteFile | null> {
    const rows = await this.select(`select=name,revision,updated_at,content&tool=eq.${encodeURIComponent(tool)}&name=eq.${encodeURIComponent(name)}`);
    const row = rows[0];
    return row === undefined ? null : file(row);
  }

  async put(tool: string, name: string, text: string, expected: number | null): Promise<PutResult> {
    const json = await this.http.request("POST", "/rest/v1/rpc/put_document", {
      body: { p_tool: tool, p_name: name, p_content: text, p_expected: expected, p_device: this.device },
      accessToken: await this.accessToken(),
    });
    const row = Array.isArray(json) ? (json[0] as Record<string, unknown> | undefined) : undefined;
    if (row === undefined) throw new SupabaseError("put_document gave no answer.", 200);
    if (row.ok === true) return { ok: true, revision: numberOf(row.revision), updatedAt: timeOf(row.updated_at) };
    if (row.revision === null || row.revision === undefined) return { ok: false, current: null };
    return { ok: false, current: file({ ...row, name }) };
  }

  private async select(query: string): Promise<Record<string, unknown>[]> {
    const json = await this.http.request("GET", `/rest/v1/documents?${query}`, { accessToken: await this.accessToken() });
    if (!Array.isArray(json)) throw new SupabaseError("The server's answer is not a list.", 200);
    return json as Record<string, unknown>[];
  }
}

function numberOf(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isSafeInteger(n)) throw new SupabaseError(`Not a revision: ${String(v)}`, 200);
  return n;
}

function timeOf(v: unknown): number {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  if (Number.isNaN(t)) throw new SupabaseError(`Not a time: ${String(v)}`, 200);
  return t;
}

function info(row: Record<string, unknown>): RemoteInfo {
  if (typeof row.name !== "string") throw new SupabaseError("A row has no name.", 200);
  return { name: row.name, revision: numberOf(row.revision), updatedAt: timeOf(row.updated_at) };
}

function file(row: Record<string, unknown>): RemoteFile {
  if (typeof row.content !== "string") throw new SupabaseError("A row has no content.", 200);
  return { ...info(row), text: row.content };
}
