import { SettingsSections, UiParts, useStore } from "@codestead/ui";
import { useEffect, useState } from "react";
import type { AccountProblem, AccountStatus } from "./core/Account.js";
import type { AccountOutcome } from "./HubApi.js";
import { HubInfo } from "./HubInfo.js";
import type { MainWindow } from "./MainWindow.js";

// MainWindow.Settings.cs: the theme and the settings dialog.

export function openSettings(w: MainWindow): void {
  w.overlay.showDialog(<SettingsPanel w={w} />, () => w.overlay.closeDialog(), 600);
}

/** After the first sync on this computer: the progress from the student's other computers is here now. */
export function showSyncNotice(w: MainWindow): void {
  const close = () => w.overlay.closeDialog();
  w.overlay.showDialog(
    <div className="cs-stack" style={{ gap: 12 }} data-dialog="sync-notice">
      <div className="cs-text" style={{ fontSize: 19, fontWeight: 700 }}>
        {w.t("sync.noticeTitle")}
      </div>
      <div className="cs-text" style={{ lineHeight: "22px" }}>
        {w.t("sync.noticeText")}
      </div>
      <div className="cs-row" style={{ justifyContent: "flex-end", marginTop: 8 }}>
        <button type="button" className="primary" onClick={close}>
          {w.t("whatsnew.close")}
        </button>
      </div>
    </div>,
    close,
    440,
  );
}

/** The settings dialog. It follows the window's state, so a change shows at once (C# opens the dialog again). */
function SettingsPanel({ w }: { w: MainWindow }) {
  useStore(w);
  const state = w.state;
  const [startsWithComputer, setStartsWithComputer] = useState<boolean | null>(null);
  useEffect(() => {
    if (w.info.autostartSupported) void w.api.startsWithComputer().then(setStartsWithComputer);
  }, [w]);

  /** A change is saved at once. */
  const set = (change: () => void) => {
    change();
    w.saveState();
    w.render();
  };

  return (
    <div className="cs-stack" style={{ gap: 10 }}>
      {SettingsSections.title(w.t("settings.title"))}
      {SettingsSections.heading(w.t("settings.language"))}
      {SettingsSections.languages(w.lang, (code) => set(() => (state.lang = code)), 110)}

      {SettingsSections.heading(w.t("settings.theme"))}
      {SettingsSections.theme(state.theme, w.t("theme.system"), w.t("theme.light"), w.t("theme.dark"), (v) =>
        set(() => {
          state.theme = v;
          w.applyTheme();
        }),
      )}

      {/* General: the tray, starting at login, updates */}
      {SettingsSections.heading(w.t("settings.general"))}
      <Toggle label={w.t("settings.hideOnToolOpen")} value={state.hideOnToolOpen} onChange={(v) => set(() => (state.hideOnToolOpen = v))} />
      <Toggle
        label={w.t("settings.closeToTray")}
        value={state.closeToTray}
        onChange={(v) =>
          set(() => {
            state.closeToTray = v;
            w.api.setCloseToTray(v);
          })
        }
      />
      {!w.info.traySupported && UiParts.text(w.t("settings.noTray"), 12.5, undefined, "muted")}
      {w.info.autostartSupported && (
        <Toggle
          label={w.t("settings.startWithComputer")}
          value={startsWithComputer ?? false}
          onChange={(v) => {
            setStartsWithComputer(v);
            void w.api.setStartsWithComputer(v).then(() => w.api.startsWithComputer().then(setStartsWithComputer));
          }}
        />
      )}
      <Toggle label={w.t("settings.autoCheck")} value={state.autoCheckUpdates} onChange={(v) => set(() => (state.autoCheckUpdates = v))} />
      <Toggle
        label={w.t("settings.autoInstall")}
        value={state.autoInstallUpdates}
        onChange={(v) => {
          set(() => (state.autoInstallUpdates = v));
          if (v) void w.installUpdatesByItself();
        }}
      />

      {(w.sandbox === "off" || w.sandbox === "on") && (
        <>
          {SettingsSections.heading(w.t("settings.sandbox"))}
          {UiParts.text(w.t(w.sandbox === "on" ? "settings.sandboxOn" : "settings.sandboxOff"), 13)}
          {w.sandbox === "off" && (
            <button type="button" className="secondary" style={{ alignSelf: "flex-start" }} disabled={w.sandboxBusy} onClick={() => void w.enableSandbox()}>
              {w.sandboxBusy ? w.t("sandbox.working") : w.t("settings.sandboxEnable")}
            </button>
          )}
          {w.sandboxError !== null && <div className="cs-text hub-error">{w.t("sandbox.failed", { error: w.sandboxError })}</div>}
        </>
      )}

      {w.info.accounts && (
        <>
          {SettingsSections.heading(w.t("settings.account"))}
          <AccountSection w={w} />
          <button type="button" className="flat hub-link" onClick={() => w.openUrl(privacyUrl(w.lang))}>
            {w.t("account.privacy")}
          </button>
        </>
      )}

      {SettingsSections.heading(w.t("settings.folder"))}
      <div className="hub-folder" dir="ltr">
        {w.info.dataRoot}
      </div>

      {SettingsSections.close(w.t("dialog.close"), () => w.overlay.closeDialog())}
      {SettingsSections.version(HubInfo.meta)}
    </div>
  );
}

/** What is saved with an account and how to delete it (docs/PRIVACY.md), in Swedish or else in English. */
export function privacyUrl(lang: string): string {
  return `https://github.com/JesperE98/Codestead/blob/main/docs/PRIVACY${lang === "sv" ? ".sv" : ""}.md`;
}

const problemKeys: Record<AccountProblem, string> = {
  email: "account.problemEmail",
  code: "account.problemCode",
  rate: "account.problemRate",
  offline: "account.problemOffline",
  "signed-out": "account.problemSignedOut",
  other: "account.failed",
};

/**
 * The student's account (docs/PLAN-KONTON-OCH-SYNK.md): signed out, an e-mail field and then a field for the code
 * from the mail; signed in, the address, Sign out and Delete account (asked twice).
 */
function AccountSection({ w }: { w: MainWindow }) {
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [email, setEmail] = useState("");
  /** The address the code was sent to, while the code field shows. */
  const [codeFor, setCodeFor] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const syncState = w.syncStatus?.state;
  useEffect(() => {
    // Again when the sync finds the sign-in no longer valid (it goes "off").
    void w.api.accountStatus().then(setStatus);
  }, [w, syncState === "off"]);

  const run = async <T,>(request: () => Promise<AccountOutcome<T>>, done: (value: T) => void) => {
    setBusy(true);
    setProblem(null);
    try {
      const r = await request();
      if ("value" in r) done(r.value);
      else {
        setProblem(w.t(problemKeys[r.problem], { error: r.error }));
        if (r.problem === "signed-out") setStatus(await w.api.accountStatus());
      }
    } finally {
      setBusy(false);
    }
  };
  const sendCode = (address: string) =>
    run(
      () => w.api.accountSendCode(address),
      () => {
        setCodeFor(address.trim());
        setCode("");
      },
    );
  const error = problem !== null && <div className="cs-text hub-error" role="alert">{problem}</div>;

  if (status === null) return null;

  if (status.email !== null)
    return (
      <div className="hub-account">
        {UiParts.text(w.t("account.signedIn", { email: status.email }), 13)}
        {!status.remembered && UiParts.text(w.t("account.notRemembered"), 12.5, undefined, "muted")}
        {w.syncStatus !== null && w.syncStatus.state !== "off" && (
          <div className="hub-account-row">
            <span className="cs-text muted hub-sync-text" style={{ fontSize: 12.5 }}>
              {w.syncText()}
            </span>
            <button type="button" className="secondary" disabled={busy || syncState === "syncing"} onClick={() => void w.syncNow()}>
              {w.t("sync.now")}
            </button>
          </div>
        )}
        {confirmDelete ? (
          <>
            {UiParts.text(w.t("account.deleteConfirm"), 13)}
            <div className="hub-account-row">
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => w.api.accountDelete(),
                    (s) => {
                      setStatus(s);
                      setConfirmDelete(false);
                    },
                  )
                }
              >
                {w.t("account.deleteYes")}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => setConfirmDelete(false)}>
                {w.t("dialog.cancel")}
              </button>
            </div>
          </>
        ) : (
          <div className="hub-account-row">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void w.api
                  .accountSignOut()
                  .then(setStatus)
                  .finally(() => setBusy(false));
              }}
            >
              {w.t("account.signOut")}
            </button>
            <button type="button" className="danger-outline" disabled={busy} onClick={() => setConfirmDelete(true)}>
              {w.t("account.delete")}
            </button>
          </div>
        )}
        {error}
      </div>
    );

  if (codeFor !== null)
    return (
      <form
        className="hub-account"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => w.api.accountVerifyCode(codeFor, code), (s) => {
            setStatus(s);
            setCodeFor(null);
            setCode("");
          });
        }}
      >
        {UiParts.text(w.t("account.codeSent", { email: codeFor }), 13)}
        <div className="hub-account-row">
          <input
            className="code"
            aria-label={w.t("account.code")}
            placeholder={w.t("account.code")}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            value={code}
            disabled={busy}
            autoFocus
            onChange={(e) => setCode(e.currentTarget.value)}
          />
          <button type="submit" className="primary" disabled={busy || code.replace(/\s+/g, "").length !== 6}>
            {w.t("account.signIn")}
          </button>
        </div>
        <div className="hub-account-row">
          <button type="button" className="flat" disabled={busy} onClick={() => void sendCode(codeFor)}>
            {w.t("account.sendAgain")}
          </button>
          <button
            type="button"
            className="flat"
            disabled={busy}
            onClick={() => {
              setCodeFor(null);
              setProblem(null);
            }}
          >
            {w.t("account.otherEmail")}
          </button>
        </div>
        {error}
      </form>
    );

  return (
    <form
      className="hub-account"
      onSubmit={(e) => {
        e.preventDefault();
        void sendCode(email);
      }}
    >
      {UiParts.text(w.t("account.intro"), 13)}
      <div className="hub-account-row">
        <input
          type="email"
          aria-label={w.t("account.email")}
          placeholder={w.t("account.email")}
          autoComplete="email"
          value={email}
          disabled={busy}
          onChange={(e) => setEmail(e.currentTarget.value)}
        />
        <button type="submit" className="primary" disabled={busy || email.trim() === ""}>
          {w.t("account.sendCode")}
        </button>
      </div>
      {error}
    </form>
  );
}

/** A setting that is on or off: its text and a switch (Avalonia's ToggleSwitch). */
function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="hub-toggle">
      <span className="cs-text">{label}</span>
      <input type="checkbox" role="switch" aria-label={label} checked={value} onChange={(e) => onChange(e.currentTarget.checked)} />
    </label>
  );
}
