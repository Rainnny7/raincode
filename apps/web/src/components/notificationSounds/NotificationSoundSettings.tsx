/**
 * Settings rows that pick, upload and preview the sound for each alert.
 *
 * @author Braydon (Rainnny)
 */
import { T, useGT, useMessages, Var } from "gt-react";
import { PlayIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { DEFAULT_ALERT_SOUND_URLS, hasNotificationSound } from "../../threadNotifications";
import { SettingsRow } from "../settings/settingsLayout";
import { useSearchableSetting } from "../settings/settingsSearch";
import { useScopedSettings } from "../settings/useScopedSettings";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import {
  type CustomSoundProblem,
  MAX_CUSTOM_SOUND_MEGABYTES,
  MAX_CUSTOM_SOUND_SECONDS,
  removeCustomSound,
  saveCustomSound,
} from "./customSound";
import { previewAlertSound, stopAlertSoundPreview } from "./playback";
import { useAlertSoundSelection } from "./selection";
import { ALERT_SOUND_PRESETS, type AlertKind } from "./sounds";

const UPLOAD_VALUE = "upload";

/** The completion and input-needed sound pickers, saved on this device. */
export function NotificationSoundSettings() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- stops preview audio, which outlives its button, when Settings closes
  useEffect(() => () => stopAlertSoundPreview(), []);
  return (
    <>
      <AlertSoundRow kind="completion" />
      <AlertSoundRow kind="input" />
    </>
  );
}

function AlertSoundRow({ kind }: { kind: AlertKind }) {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const enabled = hasNotificationSound(useScopedSettings((settings) => settings.notificationMode));
  const [selection, setSelection] = useAlertSoundSelection(kind);
  const [message, setMessage] = useState<CustomSoundProblem | "fallback" | "failed" | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const setting = searchableSetting(kind === "completion" ? "completion-sound" : "input-sound");
  const { sound, custom } = selection;

  const soundLabel =
    sound === "default"
      ? gt({ context: "the built-in alert sound" })`Default`
      : sound === "none"
        ? gt({ context: "no alert sound" })`None`
        : sound === "custom"
          ? (custom?.name ?? gt`Custom file`)
          : m(ALERT_SOUND_PRESETS[sound].label);

  const choose = (value: string) => {
    if (value === UPLOAD_VALUE) {
      fileInput.current?.click();
      return;
    }
    stopAlertSoundPreview();
    setMessage(null);
    setSelection((current) => ({ ...current, sound: value as typeof sound }));
  };

  const upload = async (file: File) => {
    stopAlertSoundPreview();
    setMessage(null);
    const problem = await saveCustomSound(kind, file);
    if (problem) {
      setMessage(problem);
      return;
    }
    setSelection({
      sound: "custom",
      custom: { id: `${Date.now()}-${Math.random()}`, name: file.name },
    });
  };

  const remove = async () => {
    stopAlertSoundPreview();
    setMessage(null);
    try {
      await removeCustomSound(kind);
    } catch {
      setMessage("storage");
      return;
    }
    setSelection({ sound: "default" });
  };

  const status = !enabled
    ? gt`Choose a thread notification option with sound to use this.`
    : message === "too-large"
      ? gt`That file is too large. Choose one of up to ${{ megabytes: MAX_CUSTOM_SOUND_MEGABYTES }} MB.`
      : message === "too-long"
        ? gt`That sound is too long. Choose one of up to ${{ seconds: MAX_CUSTOM_SOUND_SECONDS }} seconds.`
        : message === "unreadable"
          ? gt`That file couldn’t be played. Choose a different audio file.`
          : message === "storage"
            ? gt`This browser couldn’t update the stored file.`
            : message === "fallback"
              ? gt`That sound couldn’t be loaded, so the default sound plays instead.`
              : message === "failed"
                ? gt`Sound couldn’t be played in this browser.`
                : null;

  return (
    <SettingsRow
      {...setting}
      description={
        kind === "completion" ? (
          <T>Plays when a thread finishes. Saved on this device only.</T>
        ) : (
          <T>Plays when a thread fails or needs input or approval. Saved on this device only.</T>
        )
      }
      status={status}
      control={
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Preview ${{ name: setting.title }}`}
            disabled={!enabled || sound === "none"}
            onClick={async () => {
              setMessage(null);
              const result = await previewAlertSound(kind, DEFAULT_ALERT_SOUND_URLS[kind]);
              if (result !== "played") setMessage(result);
            }}
          >
            <PlayIcon />
          </Button>
          <Select
            value={sound}
            disabled={!enabled}
            onValueChange={(value) => {
              if (value !== null) choose(value);
            }}
          >
            <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={setting.title}>
              <SelectValue>{soundLabel}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              <SelectItem hideIndicator value="default">
                {gt({ context: "the built-in alert sound" })`Default`}
              </SelectItem>
              {Object.entries(ALERT_SOUND_PRESETS).map(([value, preset]) => (
                <SelectItem key={value} hideIndicator value={value}>
                  {m(preset.label)}
                </SelectItem>
              ))}
              <SelectItem hideIndicator value="none">
                {gt({ context: "no alert sound" })`None`}
              </SelectItem>
              {custom ? (
                <SelectItem hideIndicator value="custom">
                  <span className="block max-w-64 truncate">{custom.name}</span>
                </SelectItem>
              ) : null}
              {custom ? null : (
                <SelectItem hideIndicator value={UPLOAD_VALUE}>
                  {gt`Choose a file…`}
                </SelectItem>
              )}
            </SelectPopup>
          </Select>
          <input
            ref={fileInput}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Cleared so choosing the same file again still fires a change.
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
        </div>
      }
    >
      {sound === "custom" && custom ? (
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <span className="min-w-0 truncate text-sm text-muted-foreground">
            <T>
              File: <Var>{custom.name}</Var>
            </T>
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={!enabled}
            onClick={() => fileInput.current?.click()}
          >
            {gt({ context: "button, picks a different audio file" })`Replace`}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void remove()}>
            {gt({ context: "button, deletes the uploaded audio file" })`Remove`}
          </Button>
        </div>
      ) : null}
    </SettingsRow>
  );
}
