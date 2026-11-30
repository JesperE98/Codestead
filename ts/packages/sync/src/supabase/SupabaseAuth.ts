import { SupabaseError, type SupabaseHttp } from "./SupabaseHttp.js";

// Signing in with a six-digit code sent by e-mail (Supabase Auth's e-mail OTP), keeping the session fresh and
// deleting the account (the delete_account function, supabase/migrations).

/** A signed-in student. The access token works for about an hour; the refresh token gets a new one. */
export interface Session {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** When the access token stops working (ms since 1970). */
  readonly expiresAt: number;
  readonly userId: string;
  readonly email: string;
}

export class SupabaseAuth {
  constructor(
    private readonly http: SupabaseHttp,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Mails a code to `email`; a new address gets an account. */
  async sendCode(email: string): Promise<void> {
    await this.http.request("POST", "/auth/v1/otp", { body: { email, create_user: true } });
  }

  /** The session for a code from the mail; a wrong or old code throws (status 403, code "otp_expired"). */
  async verifyCode(email: string, code: string): Promise<Session> {
    return this.sessionOf(await this.http.request("POST", "/auth/v1/verify", { body: { type: "email", email, token: code } }));
  }

  /** A new session for a refresh token (each refresh token works once). A revoked one throws with status 400 or 401. */
  async refresh(refreshToken: string): Promise<Session> {
    return this.sessionOf(await this.http.request("POST", "/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: refreshToken } }));
  }

  /** Ends the session on the server (its refresh token stops working). An already ended session is fine. */
  async signOut(accessToken: string): Promise<void> {
    try {
      await this.http.request("POST", "/auth/v1/logout?scope=local", { accessToken });
    } catch (e) {
      if (!(e instanceof SupabaseError && (e.status === 401 || e.status === 403 || e.status === 404))) throw e;
    }
  }

  /** Deletes the signed-in student and everything synced (delete_account). */
  async deleteAccount(accessToken: string): Promise<void> {
    await this.http.request("POST", "/rest/v1/rpc/delete_account", { body: {}, accessToken });
  }

  private sessionOf(json: unknown): Session {
    const o = typeof json === "object" && json !== null ? (json as Record<string, unknown>) : {};
    const user = typeof o.user === "object" && o.user !== null ? (o.user as Record<string, unknown>) : {};
    const access = o.access_token, refresh = o.refresh_token, id = user.id, email = user.email;
    if (typeof access !== "string" || typeof refresh !== "string" || typeof id !== "string" || typeof email !== "string")
      throw new SupabaseError("The server's answer has no session.", 200);
    const expiresAt =
      typeof o.expires_at === "number" ? o.expires_at * 1000 : this.now() + (typeof o.expires_in === "number" ? o.expires_in : 3600) * 1000;
    return { accessToken: access, refreshToken: refresh, expiresAt, userId: id, email };
  }
}
