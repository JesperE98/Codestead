import { type Session, SupabaseError } from "@codestead/sync";
import { describe, expect, it } from "vitest";
import { Account, type AuthClient, type SessionVault } from "../src/core/Account.js";

class MemoryVault implements SessionVault {
  text: string | null = null;
  constructor(readonly secure = true) {}
  load = () => this.text;
  save = (t: string | null) => void (this.text = t);
}

const session = (n: number, expiresAt: number): Session => ({ accessToken: `acc${n}`, refreshToken: `ref${n}`, expiresAt, userId: "u1", email: "a@example.com" });

/** A fake Supabase Auth: counts the calls; `fail` makes the next call throw. */
class FakeAuth implements AuthClient {
  calls: string[] = [];
  fail: SupabaseError | null = null;
  next = 2;
  constructor(private readonly clock: { t: number }) {}
  private run<T>(call: string, value: () => T): Promise<T> {
    this.calls.push(call);
    const f = this.fail;
    this.fail = null;
    return f ? Promise.reject(f) : Promise.resolve(value());
  }
  sendCode = (email: string) => this.run(`send ${email}`, () => undefined);
  verifyCode = (email: string, code: string) => this.run(`verify ${email} ${code}`, () => session(1, this.clock.t + 3_600_000));
  refresh = (token: string) => this.run(`refresh ${token}`, () => session(this.next++, this.clock.t + 3_600_000));
  signOut = (token: string) => this.run(`signOut ${token}`, () => undefined);
  deleteAccount = (token: string) => this.run(`delete ${token}`, () => undefined);
}

function setup(vault = new MemoryVault()) {
  const clock = { t: 1_000_000 };
  const auth = new FakeAuth(clock);
  return { clock, auth, vault, account: new Account(auth, vault, () => clock.t) };
}

describe("AccountTests", () => {
  it("loggar in med en kod och minns inloggningen till nästa start", async () => {
    const { clock, auth, vault, account } = setup();
    expect(account.status).toEqual({ email: null, remembered: true });

    await account.sendCode("  a@example.com ");
    expect(await account.verifyCode("a@example.com", "123 456")).toEqual({ email: "a@example.com", remembered: true });
    expect(auth.calls).toEqual(["send a@example.com", "verify a@example.com 123456"]);

    const again = new Account(auth, vault, () => clock.t);
    expect(again.status.email).toBe("a@example.com");
    expect(await again.accessToken()).toBe("acc1");
  });

  it("kontrollerar adressen och koden innan något skickas", async () => {
    const { auth, account } = setup();
    await expect(account.sendCode("inte en adress")).rejects.toMatchObject({ problem: "email" });
    await expect(account.verifyCode("a@example.com", "12345")).rejects.toMatchObject({ problem: "code" });
    expect(auth.calls).toEqual([]);
  });

  it("Supabases fel blir orsaker som fönstret kan visa", async () => {
    const { auth, account } = setup();
    auth.fail = new SupabaseError("Token has expired or is invalid", 403, "otp_expired");
    await expect(account.verifyCode("a@example.com", "000000")).rejects.toMatchObject({ problem: "code" });
    auth.fail = new SupabaseError("email rate limit exceeded", 429, "over_email_send_rate_limit");
    await expect(account.sendCode("a@example.com")).rejects.toMatchObject({ problem: "rate" });
    auth.fail = new SupabaseError("Could not reach the server: ENOTFOUND", 0);
    await expect(account.sendCode("a@example.com")).rejects.toMatchObject({ problem: "offline" });
    expect(account.status.email).toBeNull();
  });

  it("förnyar en token som snart går ut, bara en gång även om flera frågar samtidigt", async () => {
    const { clock, auth, vault, account } = setup();
    await account.verifyCode("a@example.com", "123456");
    expect(await account.accessToken()).toBe("acc1");

    clock.t += 3_600_000 - 30_000;
    const tokens = await Promise.all([account.accessToken(), account.accessToken(), account.accessToken()]);
    expect(tokens).toEqual(["acc2", "acc2", "acc2"]);
    expect(auth.calls.filter((c) => c.startsWith("refresh"))).toEqual(["refresh ref1"]);
    expect(JSON.parse(vault.text!).refreshToken).toBe("ref2");
  });

  it("en inloggning som servern inte längre känner till glöms", async () => {
    const { clock, auth, vault, account } = setup();
    await account.verifyCode("a@example.com", "123456");
    clock.t += 3_600_000;
    auth.fail = new SupabaseError("Invalid Refresh Token: Already Used", 400, "refresh_token_already_used");

    await expect(account.accessToken()).rejects.toMatchObject({ problem: "signed-out" });
    expect(account.status.email).toBeNull();
    expect(vault.text).toBeNull();
  });

  it("utan nät är man fortfarande inloggad", async () => {
    const { clock, auth, account } = setup();
    await account.verifyCode("a@example.com", "123456");
    clock.t += 3_600_000;
    auth.fail = new SupabaseError("Could not reach the server: ENOTFOUND", 0);

    await expect(account.accessToken()).rejects.toMatchObject({ problem: "offline" });
    expect(account.status.email).toBe("a@example.com");
    expect(await account.accessToken()).toBe("acc2");
  });

  it("utloggning glömmer inloggningen och avslutar den på servern", async () => {
    const { auth, vault, account } = setup();
    await account.verifyCode("a@example.com", "123456");
    await account.signOut();
    expect(account.status.email).toBeNull();
    expect(vault.text).toBeNull();
    expect(auth.calls.at(-1)).toBe("signOut acc1");
  });

  it("radera konto anropar servern och loggar ut", async () => {
    const { auth, account } = setup();
    await account.verifyCode("a@example.com", "123456");
    await account.deleteAccount();
    expect(auth.calls.at(-1)).toBe("delete acc1");
    expect(account.signedIn).toBe(false);
    await expect(account.deleteAccount()).rejects.toMatchObject({ problem: "signed-out" });
  });

  it("där inloggningen inte kan sparas säkert sparas den inte alls", async () => {
    const vault = new MemoryVault(false);
    vault.text = JSON.stringify(session(9, 9e15));
    const { account } = setup(vault);
    expect(account.status).toEqual({ email: null, remembered: false });

    await account.verifyCode("a@example.com", "123456");
    expect(account.status).toEqual({ email: "a@example.com", remembered: false });
    expect(vault.text).toBe(JSON.stringify(session(9, 9e15)));
  });
});
