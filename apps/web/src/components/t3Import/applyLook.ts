/**
 * Applies the official app's look and sidebar choices to this client. Everything already changed
 * here stays as it is.
 *
 * @author Braydon (Rainnny)
 */
import { type ClientSettings, DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as Equal from "effect/Equal";

import { persistClientSettingsUpdate } from "../../hooks/useSettings";
import { CUSTOM_THEMES_STORAGE_KEY } from "../../themePalette";

/** Takes each official setting that is still on its default here. */
function mergeClientSettings(current: ClientSettings, official: ClientSettings): ClientSettings {
  const added = Object.entries(official).filter(
    ([key]) =>
      // Each app decides for itself whether its first start is over.
      key !== "onboardingCompletedAt" &&
      Equal.equals(
        current[key as keyof ClientSettings],
        DEFAULT_CLIENT_SETTINGS[key as keyof ClientSettings],
      ),
  );
  return { ...current, ...Object.fromEntries(added) };
}

async function applyTheme() {
  const theme = Object.entries((await window.desktopBridge?.getOfficialTheme?.()) ?? {});
  // The theme keys only mean something together, so a theme chosen here keeps all of its own.
  if (theme.length === 0 || theme.some(([key]) => localStorage.getItem(key) !== null)) return;
  for (const [key, value] of theme) localStorage.setItem(key, value);
  // Browsers only tell other windows about a write; this one has to redraw too.
  window.dispatchEvent(new StorageEvent("storage", { key: CUSTOM_THEMES_STORAGE_KEY }));
}

export async function applyOfficialLook(official: ClientSettings): Promise<void> {
  await persistClientSettingsUpdate((current) => mergeClientSettings(current, official));
  await applyTheme();
}
