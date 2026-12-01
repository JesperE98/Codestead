import { type Session, type SupabaseAuth, SupabaseError } from "@codestead/sync";

// The student's account in the hub (docs/PLAN-KONTON-OCH-SYNK.md): signing in with a code sent by e-mail, the saved
// session, a fresh access token for syncing, signing out and deleting the account. It runs in the main process; the
// window asks for it over IPC (HubApi's account* methods).

/** Where the session is kept between runs (electron/main.ts: encrypted with Electron's safeStorage). */
export interface SessionVault {
  /** Whether the session can be kept safely on this computer; if not, it lasts until the hub quits. */
  readonly secure: boolean;
  load(): string | null;
  /** Saves the session's text, or removes it (null). */
  save(text: string | null): void;
}

/** What the window shows. */
export interface AccountStatus {
  /** The signed-in student's address, or null. */
  email: string | null;
  /** The sign-in is kept for the next start of the hub. */
  remembered: boolean;
}

/** Why something failed, for the window's texts. */
export type AccountProblem = "email" | "code" | "rate" | "offline" | "signed-out" | "other";

export class AccountError extends Error {
  constructor(
    readonly problem: AccountProblem,
    message: string,
  ) {
    super(message);
    this.name = "AccountError";
  }
}

/** The part of SupabaseAuth the account uses (tests give a fake). */
export type AuthClient = Pick<SupabaseAuth, "sendCode" | "verifyCode" | "refresh" | "signOut" | "deleteAccount">;

/** An access token this close to running out is refreshed first. */
const refreshMargin = 60_000;

export class Account {
  private session: Session | null;
  private refreshing: Promise<Session> | null = null;

  constructor(
    private readonly auth: AuthClient,
    private readonly vault: SessionVault,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.session = vault.secure ? parseSession(vault.load()) : null;
  }

  static isEmail(text: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) && text.length <= 254;
  }

  get status(): AccountStatus {
    return { email: this.session?.email ?? null, remembered: this.vault.secure };
  }

  get signedIn(): boolean {
    return this.session !== null;
  }

  /** The signed-in student's id (Supabase's user id), or null. */
  get userId(): string | null {
    return this.session?.userId ?? null;
  }

  /** Mails a six-digit code to the address. */
  async sendCode(email: string): Promise<void> {
    const address = email.trim();
    if (!Account.isEmail(address)) throw new AccountError("email", `${address} is not an e-mail address.`);
    await this.call(() => this.auth.sendCode(address));
  }

  /** Signs in with the code from the mail. */
  async verifyCode(email: string, code: string): Promise<AccountStatus> {
    const digits = code.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(digits)) throw new AccountError("code", "The code is six digits.");
    this.keep(await this.call(() => this.auth.verifyCode(email.trim(), digits)));
    return this.status;
  }

  /** An access token that works for at least another minute, refreshed when needed (one refresh at a time). */
  async accessToken(): Promise<string> {
    const s = this.session;
    if (s === null) throw new AccountError("signed-out", "Not signed in.");
    if (s.expiresAt - refreshMargin > this.now()) return s.accessToken;
    this.refreshing ??= this.call(() => this.auth.refresh(s.refreshToken))
      .then((fresh) => {
        if (this.session === s) this.keep(fresh);
        return fresh;
      })
      .finally(() => {
        this.refreshing = null;
      });
    return (await this.refreshing).accessToken;
  }

  /** Signs out here, and ends the session on the server when it can be reached. */
  async signOut(): Promise<void> {
    if (this.session === null) return;
    const token = await this.accessToken().catch(() => null);
    this.forget();
    if (token !== null) await this.auth.signOut(token).catch(() => {});
  }

  /** Deletes the account and everything synced with it; the files on this computer stay. */
  async deleteAccount(): Promise<void> {
    const token = await this.accessToken();
    await this.call(() => this.auth.deleteAccount(token));
    this.forget();
  }

  private keep(session: Session): void {
    this.session = session;
    if (this.vault.secure) this.vault.save(JSON.stringify(session));
  }

  private forget(): void {
    this.session = null;
    this.vault.save(null);
  }

  /** Runs a request; Supabase's errors become AccountErrors, and a session the server no longer knows is forgotten. */
  private async call<T>(request: () => Promise<T>): Promise<T> {
    try {
      return await request();
    } catch (e) {
      if (!(e instanceof SupabaseError)) throw e;
      const problem = problemOf(e);
      if (problem === "signed-out") this.forget();
      throw new AccountError(problem, e.message);
    }
  }
}

function problemOf(e: SupabaseError): AccountProblem {
  if (e.status === 0) return "offline";
  if (e.status === 429 || (e.code !== null && /rate_limit/.test(e.code))) return "rate";
  if (e.code === "otp_expired" || e.code === "otp_disabled") return "code";
  if (e.code === "email_address_invalid" || e.code === "validation_failed") return "email";
  if (e.code === "refresh_token_not_found" || e.code === "refresh_token_already_used" || e.code === "session_not_found" || e.code === "user_not_found" || e.code === "invalid_grant" || e.status === 401)
    return "signed-out";
  return "other";
}

function parseSession(text: string | null): Session | null {
  if (text === null) return null;
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    const ok = ["accessToken", "refreshToken", "userId", "email"].every((k) => typeof o[k] === "string") && typeof o.expiresAt === "number";
    return ok ? (o as unknown as Session) : null;
  } catch {
    return null;
  }
}
