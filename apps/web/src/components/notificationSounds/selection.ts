/**
 * Which sound each alert plays. Kept in this browser's storage rather than in client settings, so
 * a choice that names a local file can never reach a device that doesn't have it.
 *
 * @author Braydon (Rainnny)
 */
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  useLocalStorage,
} from "../../hooks/useLocalStorage";
import { type AlertKind, AlertSoundSelection, DEFAULT_ALERT_SOUND_SELECTION } from "./sounds";

const storageKey = (kind: AlertKind) => `raincode:alert-sound:${kind}`;

/** Reads the current choice at call time, so changes from any window apply to the next alert. */
export function readAlertSoundSelection(kind: AlertKind): AlertSoundSelection {
  return readLocalStorageValue(
    storageKey(kind),
    DEFAULT_ALERT_SOUND_SELECTION,
    AlertSoundSelection,
  );
}

/** The saved choice and its setter, kept current across windows. */
export function useAlertSoundSelection(kind: AlertKind) {
  return useLocalStorage(storageKey(kind), DEFAULT_ALERT_SOUND_SELECTION, AlertSoundSelection);
}

/** Calls back when either alert's choice changes, here or in another window. */
export function subscribeAlertSoundSelections(onChange: (kind: AlertKind) => void) {
  if (typeof window === "undefined") return;
  for (const kind of ["completion", "input"] as const) {
    subscribeLocalStorageKey(storageKey(kind), () => onChange(kind));
  }
}

/** Lets "Restore defaults" see and undo the sound choices. Uploaded files are kept. */
export function useAlertSoundDefaults() {
  const [completion, setCompletion] = useAlertSoundSelection("completion");
  const [input, setInput] = useAlertSoundSelection("input");
  return {
    changed: completion.sound !== "default" || input.sound !== "default",
    restore: () => {
      setCompletion((current) => ({ ...current, sound: "default" }));
      setInput((current) => ({ ...current, sound: "default" }));
    },
  };
}
