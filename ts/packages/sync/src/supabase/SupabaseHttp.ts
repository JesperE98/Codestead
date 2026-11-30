// The small part of Supabase's HTTP API the hub uses – Auth (GoTrue) for signing in with a code, and the REST API
// (PostgREST) for the documents table and its functions (supabase/migrations) – over plain fetch, so it needs no
// client library and the tests give it a fake.

/** The project: its URL and its public anon key (row level security decides what a student may read and write). */
export interface SupabaseConfig {
  readonly url: string;
  readonly anonKey: string;
}

/** The part of fetch() used here (global fetch, or Electron's net.fetch). */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<Response>;

/** A request Supabase answered with an error status, or one that never got an answer (status 0). */
export class SupabaseError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Supabase's error code, e.g. "otp_expired" or "over_email_send_rate_limit", when it gave one. */
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = "SupabaseError";
  }
}

export class SupabaseHttp {
  private readonly base: string;

  constructor(
    readonly config: SupabaseConfig,
    private readonly fetchFn: FetchLike,
    private readonly timeoutMs = 30_000,
  ) {
    this.base = config.url.replace(/\/+$/, "");
  }

  /** Sends a request to `path` (e.g. "/auth/v1/otp") and returns its JSON (null for an empty answer). */
  async request(method: string, path: string, options: { body?: unknown; accessToken?: string } = {}): Promise<unknown> {
    const headers: Record<string, string> = {
      apikey: this.config.anonKey,
      Authorization: `Bearer ${options.accessToken ?? this.config.anonKey}`,
    };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    let text: string;
    try {
      response = await this.fetchFn(this.base + path, {
        method,
        headers,
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        signal: controller.signal,
      });
      text = await response.text();
    } catch (e) {
      const reason = controller.signal.aborted ? `no answer in ${this.timeoutMs / 1000} seconds` : e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e);
      throw new SupabaseError(`Could not reach the server: ${reason}`, 0);
    } finally {
      clearTimeout(timer);
    }
    let json: unknown = null;
    if (text.trim() !== "") {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    if (!response.ok) throw errorOf(response.status, json, text);
    return json;
  }
}

/** Supabase's error bodies: Auth's { code, error_code, msg } or { error, error_description }, PostgREST's { code, message }. */
function errorOf(status: number, json: unknown, text: string): SupabaseError {
  const o = typeof json === "object" && json !== null ? (json as Record<string, unknown>) : {};
  const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
  const message = str(o.msg) ?? str(o.message) ?? str(o.error_description) ?? str(o.error) ?? (text.trim().slice(0, 200) || `status ${status}`);
  const code = str(o.error_code) ?? str(o.code) ?? str(o.error);
  return new SupabaseError(message, status, code);
}
