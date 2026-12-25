/**
 * Installing, updating and starring gallery themes on this device.
 * An installed theme is an ordinary custom theme in a collection of its own. The versions it was
 * installed from live beside the theme library, because stored themes keep only fields they know.
 *
 * @author Braydon (Rainnny)
 */
import * as Schema from "effect/Schema";

import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";
import { getThemeSnapshot, refreshTheme, setAppearanceMode, setTheme } from "../../hooks/useTheme";
import {
  getCustomThemes,
  getStoredCustomThemeCollection,
  parseThemeFile,
  replaceCustomThemeCollection,
  singleAppearanceOf,
  type ThemeAppearance,
  type ThemeDefinition,
} from "../../themePalette";
import type { MessageResolver } from "../../i18n/messages";
import {
  galleryThemeId,
  pruneGalleryBackgrounds,
  saveGalleryBackground,
} from "./galleryBackground";
import { fetchGalleryBackground, fetchGalleryThemeFile, type GalleryEntry } from "./gallerySource";

const COLLECTION_PREFIX = "t3themes:";
const FAVORITES_KEY = "t3code:theme-gallery-favorites:v1";
const INSTALLS_KEY = "t3code:theme-gallery-installs:v1";

const Favorites = Schema.Array(Schema.String);
const NO_FAVORITES: typeof Favorites.Type = [];

const Installs = Schema.Record(
  Schema.String,
  Schema.Struct({
    sha: Schema.NullOr(Schema.String),
    backgroundSha: Schema.NullOr(Schema.String),
    fingerprint: Schema.String,
  }),
);
type Installs = typeof Installs.Type;
const NO_INSTALLS: Installs = {};

/** Where an installed theme stands against the gallery. */
export interface GalleryInstall {
  readonly theme: ThemeDefinition;
  readonly updateAvailable: boolean;
}

/** Starred theme ids on this device, and a toggle. */
export function useGalleryFavorites() {
  const [favorites, setFavorites] = useLocalStorage(FAVORITES_KEY, NO_FAVORITES, Favorites);
  const toggleFavorite = (id: string) =>
    setFavorites((current) =>
      current.includes(id) ? current.filter((favorite) => favorite !== id) : [...current, id],
    );
  return { favorites, toggleFavorite };
}

/** Version records of installed gallery themes. */
export function useGalleryInstallRecords(): Installs {
  return useLocalStorage(INSTALLS_KEY, NO_INSTALLS, Installs)[0];
}

function fingerprintOf(theme: ThemeDefinition): string {
  // Sorted keys, so rewriting the library in another order does not look like an edit.
  const text = JSON.stringify(theme, (_key, value: unknown) =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
  return `${text.length}:${hash >>> 0}`;
}

/** Compares the installed copy of `entry`, if there is one, with the gallery. */
export function galleryInstallOf(
  entry: GalleryEntry,
  customThemes: ReadonlyArray<ThemeDefinition>,
  records: Installs,
): GalleryInstall | null {
  const theme = customThemes.find(
    (candidate) => candidate.collection?.id === `${COLLECTION_PREFIX}${entry.id}`,
  );
  if (!theme) return null;
  const record = records[entry.id];
  return {
    theme,
    // The website fallback has no versions to compare.
    updateAvailable:
      entry.sha !== null &&
      (record === undefined ||
        record.sha !== entry.sha ||
        record.backgroundSha !== (entry.background?.sha ?? null)),
  };
}

/** Whether installing `entry` would overwrite changes the user made to their copy. */
export function isGalleryThemeEdited(entry: GalleryEntry): boolean {
  const records = readLocalStorageValue(INSTALLS_KEY, NO_INSTALLS, Installs);
  const installed = galleryInstallOf(entry, getCustomThemes(), records);
  return installed !== null && records[entry.id]?.fingerprint !== fingerprintOf(installed.theme);
}

/** A downloaded theme that has passed the theme parser. `background` is still downloading. */
export interface GalleryDownload {
  readonly entry: GalleryEntry;
  readonly theme: ThemeDefinition;
  readonly background: Promise<Blob | null>;
  /** Stops the background download. */
  readonly cancel: () => void;
}

/** Downloads and validates a theme. A background that fails or is cancelled resolves to null. */
export async function downloadGalleryTheme(
  entry: GalleryEntry,
  commit: string,
  messages: MessageResolver,
): Promise<GalleryDownload> {
  const controller = new AbortController();
  const { signal } = controller;
  const parsed = parseThemeFile(await fetchGalleryThemeFile(commit, entry.id, signal), messages);
  return {
    entry,
    theme: {
      ...parsed,
      id: galleryThemeId(entry.id),
      collection: { id: `${COLLECTION_PREFIX}${entry.id}`, label: parsed.label },
    },
    background:
      entry.background === null
        ? Promise.resolve(null)
        : fetchGalleryBackground(commit, entry.id, entry.background, signal).catch(() => null),
    cancel: () => controller.abort(),
  };
}

/**
 * Saves a downloaded theme over any earlier copy, and repaints it if it is in use.
 * Throws when the theme library cannot be written.
 */
export async function installGalleryTheme({
  entry,
  theme,
  background,
}: GalleryDownload): Promise<{ theme: ThemeDefinition; backgroundMissing: boolean }> {
  const image = await background;
  const [installed] = replaceCustomThemeCollection(`${COLLECTION_PREFIX}${entry.id}`, [theme]);
  let backgroundSaved = image !== null;
  try {
    await saveGalleryBackground(theme.id, image);
  } catch {
    backgroundSaved = false;
  }
  const record: Installs[string] = {
    sha: entry.sha,
    // Null after a failure, so the card offers an update that tries the image again.
    backgroundSha: backgroundSaved ? (entry.background?.sha ?? null) : null,
    fingerprint: fingerprintOf(installed!),
  };
  writeLocalStorageValue(
    INSTALLS_KEY,
    (records) => ({ ...records, [entry.id]: record }),
    NO_INSTALLS,
    Installs,
  );
  refreshTheme({ preservePreview: true });
  return {
    theme: installed!,
    backgroundMissing: entry.background !== null && !backgroundSaved,
  };
}

/**
 * Switches the app to an installed theme. A theme with one appearance takes only that half of the
 * light/dark pair, as in Settings, and the app moves to that appearance so the theme is visible.
 */
export function activateGalleryTheme(
  theme: ThemeDefinition,
  setThemeHalf: (appearance: ThemeAppearance, themeId: string) => boolean,
): boolean {
  const appearance = singleAppearanceOf(theme);
  if (appearance === null) return setTheme(theme.id);
  if (!setThemeHalf(appearance, theme.id)) return false;
  return getThemeSnapshot().resolvedTheme === appearance || setAppearanceMode(appearance);
}

/** Drops wallpapers and version records of gallery themes the user has removed. */
export async function pruneGalleryInstalls(): Promise<void> {
  // Throws when the library cannot be read, which must not count as every theme being removed.
  getStoredCustomThemeCollection(COLLECTION_PREFIX);
  await pruneGalleryBackgrounds((themeId) =>
    getCustomThemes().some((theme) => theme.id === themeId),
  );
  const records = readLocalStorageValue(INSTALLS_KEY, NO_INSTALLS, Installs);
  const installedIds = new Set(getCustomThemes().map((theme) => theme.collection?.id));
  const kept = Object.entries(records).filter(([id]) =>
    installedIds.has(`${COLLECTION_PREFIX}${id}`),
  );
  if (kept.length === Object.keys(records).length) return;
  writeLocalStorageValue(INSTALLS_KEY, Object.fromEntries(kept), NO_INSTALLS, Installs);
}
