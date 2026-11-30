import { describe, expect, it } from "vitest";
import { type FetchLike, SupabaseAuth, SupabaseBackend, SupabaseError, SupabaseHttp } from "../src/index.js";

interface Sent {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A fake Supabase: records each request and answers with the next reply (status and JSON body). */
function fake(...replies: { status?: number; json?: unknown }[]) {
  const sent: Sent[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    sent.push({ method: init.method, url, headers: init.headers, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    const r = replies.shift() ?? { status: 500, json: { message: "no reply left" } };
    return new Response(r.json === undefined ? null : JSON.stringify(r.json), { status: r.status ?? 200 });
  };
  const http = new SupabaseHttp({ url: "https://abc.supabase.co/", anonKey: "anon" }, fetchFn);
  return { sent, http };
}

const sessionJson = {
  access_token: "acc",
  refresh_token: "ref",
  expires_in: 3600,
  expires_at: 1_800_000_000,
  user: { id: "u1", email: "a@example.com" },
};

describe("SupabaseTests", () => {
  it("skickar en kod och loggar in med den", async () => {
    const { sent, http } = fake({ json: {} }, { json: sessionJson });
    const auth = new SupabaseAuth(http);

    await auth.sendCode("a@example.com");
    const session = await auth.verifyCode("a@example.com", "123456");

    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual(["POST https://abc.supabase.co/auth/v1/otp", "POST https://abc.supabase.co/auth/v1/verify"]);
    expect(sent[0]!.body).toEqual({ email: "a@example.com", create_user: true });
    expect(sent[1]!.body).toEqual({ type: "email", email: "a@example.com", token: "123456" });
    expect(sent[0]!.headers).toMatchObject({ apikey: "anon", Authorization: "Bearer anon" });
    expect(session).toEqual({ accessToken: "acc", refreshToken: "ref", expiresAt: 1_800_000_000_000, userId: "u1", email: "a@example.com" });
  });

  it("utan expires_at räknas utgången från expires_in", async () => {
    const { http } = fake({ json: { ...sessionJson, expires_at: undefined } });
    const session = await new SupabaseAuth(http, () => 1000).refresh("ref");
    expect(session.expiresAt).toBe(1000 + 3600 * 1000);
  });

  it("fel från servern blir SupabaseError med status, kod och meddelande", async () => {
    const { http } = fake(
      { status: 403, json: { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" } },
      { status: 400, json: { error: "invalid_grant", error_description: "Invalid Refresh Token" } },
    );
    const auth = new SupabaseAuth(http);

    const wrong = await auth.verifyCode("a@example.com", "000000").catch((e: unknown) => e);
    expect(wrong).toBeInstanceOf(SupabaseError);
    expect(wrong).toMatchObject({ status: 403, code: "otp_expired", message: "Token has expired or is invalid" });

    await expect(auth.refresh("old")).rejects.toMatchObject({ status: 400, code: "invalid_grant", message: "Invalid Refresh Token" });
  });

  it("utan nät blir det status 0", async () => {
    const http = new SupabaseHttp({ url: "https://abc.supabase.co", anonKey: "anon" }, () => Promise.reject(new TypeError("fetch failed", { cause: new Error("ENOTFOUND") })));
    await expect(new SupabaseAuth(http).sendCode("a@example.com")).rejects.toMatchObject({ status: 0, message: "Could not reach the server: ENOTFOUND" });
  });

  it("utloggning godtar en session som redan är slut, och radering anropar delete_account", async () => {
    const { sent, http } = fake({ status: 401, json: { msg: "invalid JWT" } }, { status: 204 });
    const auth = new SupabaseAuth(http);
    await auth.signOut("acc");
    await auth.deleteAccount("acc");
    expect(sent.map((s) => `${s.method} ${s.url} ${s.headers.Authorization}`)).toEqual([
      "POST https://abc.supabase.co/auth/v1/logout?scope=local Bearer acc",
      "POST https://abc.supabase.co/rest/v1/rpc/delete_account Bearer acc",
    ]);
  });

  it("backenden listar, hämtar och skriver elevens filer med elevens token", async () => {
    const { sent, http } = fake(
      { json: [{ name: "state", revision: 2, updated_at: "2026-11-30T12:00:00+00:00" }] },
      { json: [{ name: "state", revision: 2, updated_at: "2026-11-30T12:00:00+00:00", content: '{"a":1}' }] },
      { json: [] },
      { json: [{ ok: true, revision: 3, updated_at: "2026-11-30T12:01:00+00:00", content: null }] },
    );
    const backend = new SupabaseBackend(http, () => Promise.resolve("acc"), "laptop");

    expect(await backend.list("codestead-gp")).toEqual([{ name: "state", revision: 2, updatedAt: Date.UTC(2026, 10, 30, 12) }]);
    expect(await backend.get("codestead-gp", "state")).toEqual({ name: "state", revision: 2, updatedAt: Date.UTC(2026, 10, 30, 12), text: '{"a":1}' });
    expect(await backend.get("codestead-gp", "project.opengl.hello-window")).toBeNull();
    expect(await backend.put("codestead-gp", "state", '{"a":2}', 2)).toEqual({ ok: true, revision: 3, updatedAt: Date.UTC(2026, 10, 30, 12, 1) });

    expect(sent.map((s) => `${s.method} ${s.url.replace("https://abc.supabase.co", "")}`)).toEqual([
      "GET /rest/v1/documents?select=name,revision,updated_at&tool=eq.codestead-gp",
      "GET /rest/v1/documents?select=name,revision,updated_at,content&tool=eq.codestead-gp&name=eq.state",
      "GET /rest/v1/documents?select=name,revision,updated_at,content&tool=eq.codestead-gp&name=eq.project.opengl.hello-window",
      "POST /rest/v1/rpc/put_document",
    ]);
    expect(sent.every((s) => s.headers.Authorization === "Bearer acc")).toBe(true);
    expect(sent[3]!.body).toEqual({ p_tool: "codestead-gp", p_name: "state", p_content: '{"a":2}', p_expected: 2, p_device: "laptop" });
  });

  it("en nekad skrivning ger den aktuella versionen, eller ingen om filen är borta", async () => {
    const { http } = fake(
      { json: [{ ok: false, revision: 5, updated_at: "2026-11-30T12:00:00Z", content: '{"b":1}' }] },
      { json: [{ ok: false, revision: null, updated_at: null, content: null }] },
    );
    const backend = new SupabaseBackend(http, () => Promise.resolve("acc"));

    expect(await backend.put("codestead-gp", "state", "{}", 4)).toEqual({
      ok: false,
      current: { name: "state", revision: 5, updatedAt: Date.UTC(2026, 10, 30, 12), text: '{"b":1}' },
    });
    expect(await backend.put("codestead-gp", "state", "{}", 4)).toEqual({ ok: false, current: null });
  });
});
