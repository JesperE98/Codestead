import { SettingsSections, UiParts, useStore } from "@codestead/ui";
import { useEffect, useState } from "react";
import type { SyncChoice } from "./HubApi.js";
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

      {w.info.sync && (
        <>
          {SettingsSections.heading(w.t("settings.sync"))}
          <SyncSection w={w} />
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

/**
 * Syncing with a folder (docs/PLAN-SYNK.md): without one, what it is for and "Choose folder …"; with one, the folder,
 * when it last synced, Sync now, another folder and Stop syncing.
 */
function SyncSection({ w }: { w: MainWindow }) {
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<SyncChoice | null>(null);
  const status = w.syncStatus;
  const folder = status?.folder ?? null;
  const choose = async () => {
    setBusy(true);
    try {
      setChoice(await w.api.syncChooseFolder());
    } finally {
      setBusy(false);
    }
  };
  const refused = choice === "data-folder" && <div className="cs-text hub-error">{w.t("sync.dataFolder")}</div>;

  if (folder === null)
    return (
      <div className="hub-sync-settings">
        {UiParts.text(w.t("sync.intro"), 13)}
        <button type="button" className="primary" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => void choose()}>
          {w.t("sync.choose")}
        </button>
        {refused}
      </div>
    );

  return (
    <div className="hub-sync-settings">
      {UiParts.text(w.t("sync.folder"), 13)}
      <div className="hub-folder" dir="ltr">
        {folder}
      </div>
      <span className="cs-text muted hub-sync-text" style={{ fontSize: 12.5 }}>
        {w.syncText()}
      </span>
      <div className="hub-sync-row">
        <button type="button" className="secondary" disabled={busy || status?.state === "syncing"} onClick={() => void w.syncNow()}>
          {w.t("sync.now")}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void choose()}>
          {w.t("sync.change")}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void w.api.syncStop()}>
          {w.t("sync.stop")}
        </button>
      </div>
      {refused}
    </div>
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
