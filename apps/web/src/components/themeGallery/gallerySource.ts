/**
 * Network access to the community theme gallery (https://t3themes.com).
 * Everything it returns is untrusted text or bytes until it has gone through the theme parser.
 *
 * @author Braydon (Rainnny)
 */
import * as Schema from "effect/Schema";
import { translatableError } from "@t3tools/client-runtime/errors";
import { msg } from "gt-react";

import type { ThemeAppearance } from "../../themePalette";

const REPOSITORY = "SunkenInTime/t3-themes";
const DEFAULT_BRANCH = "main";
/** The gallery's website, which also hosts the screenshots. */
export const GALLERY_SITE_URL = "https://t3themes.com";

const REQUEST_TIMEOUT_MS = 15_000;
const BACKGROUND_TIMEOUT_MS = 90_000;
const MAX_THEME_FILE_LENGTH = 512 * 1024;
const MAX_BACKGROUND_BYTES = 32 * 1024 * 1024;

const BACKGROUND_MIME_TYPES: Readonly<Record<string, string>> = {
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const GalleryBackground = Schema.Struct({ sha: Schema.String, extension: Schema.String });

/** One published theme. `sha` is null when only the website could be read, which has no versions. */
export const GalleryEntry = Schema.Struct({
  id: Schema.String,
  sha: Schema.NullOr(Schema.String),
  background: Schema.NullOr(GalleryBackground),
});
export type GalleryEntry = typeof GalleryEntry.Type;

/** Every published theme at one commit. */
export const GalleryListing = Schema.Struct({
  commit: Schema.String,
  fetchedAt: Schema.Number,
  entries: Schema.Array(GalleryEntry),
});
export type GalleryListing = typeof GalleryListing.Type;

const decodeTree = Schema.decodeUnknownSync(
  Schema.Struct({
    sha: Schema.String,
    tree: Schema.Array(
      Schema.Struct({
        path: Schema.String,
        sha: Schema.String,
        size: Schema.optional(Schema.Number),
      }),
    ),
  }),
);

async function request(url: string, signal: AbortSignal, timeoutMs = REQUEST_TIMEOUT_MS) {
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
  });
  if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}.`);
  return response;
}

async function fetchRepositoryListing(signal: AbortSignal): Promise<GalleryListing> {
  const response = await request(
    `https://api.github.com/repos/${REPOSITORY}/git/trees/${DEFAULT_BRANCH}?recursive=1`,
    signal,
  );
  const { sha: commit, tree } = decodeTree(await response.json());
  const backgrounds = new Map<string, NonNullable<GalleryEntry["background"]>>();
  const themes: Array<{ id: string; sha: string }> = [];
  for (const file of tree) {
    const match = /^themes\/([a-z0-9][a-z0-9-]{0,47})\.([a-z]+)$/.exec(file.path);
    if (!match) continue;
    const id = match[1]!;
    const extension = match[2]!;
    const size = file.size ?? 0;
    if (extension === "json") {
      if (size <= MAX_THEME_FILE_LENGTH) themes.push({ id, sha: file.sha });
    } else if (extension in BACKGROUND_MIME_TYPES && size <= MAX_BACKGROUND_BYTES) {
      backgrounds.set(id, { sha: file.sha, extension });
    }
  }
  if (themes.length === 0) throw new Error("The theme repository lists no themes.");
  return {
    commit,
    fetchedAt: Date.now(),
    entries: themes.map((theme) => ({ ...theme, background: backgrounds.get(theme.id) ?? null })),
  };
}

// GitHub allows 60 anonymous listings an hour per network, which a shared office can use up.
async function fetchWebsiteListing(signal: AbortSignal): Promise<GalleryListing> {
  const page = await (await request(`${GALLERY_SITE_URL}/`, signal)).text();
  const ids = new Set(
    Array.from(
      page.matchAll(/\/shots\/([a-z0-9][a-z0-9-]{0,47})-(?:dark|light)\.png/g),
      (match) => match[1]!,
    ),
  );
  if (ids.size === 0) throw new Error("The gallery website lists no themes.");
  return {
    commit: DEFAULT_BRANCH,
    fetchedAt: Date.now(),
    entries: [...ids].sort().map((id) => ({ id, sha: null, background: null })),
  };
}

/** Reads the current list of themes. `allowWebsite` permits the fallback without versions. */
export async function fetchGalleryListing(
  signal: AbortSignal,
  { allowWebsite }: { readonly allowWebsite: boolean },
): Promise<GalleryListing> {
  try {
    return await fetchRepositoryListing(signal);
  } catch (cause) {
    if (!allowWebsite || signal.aborted) throw cause;
    return fetchWebsiteListing(signal);
  }
}

// jsDelivr covers networks that block raw.githubusercontent.com, but refuses a few files itself.
async function requestFile(
  commit: string,
  path: string,
  signal: AbortSignal,
  timeoutMs?: number,
): Promise<Response> {
  try {
    return await request(
      `https://raw.githubusercontent.com/${REPOSITORY}/${commit}/${path}`,
      signal,
      timeoutMs,
    );
  } catch (cause) {
    if (signal.aborted) throw cause;
  }
  try {
    return await request(
      `https://cdn.jsdelivr.net/gh/${REPOSITORY}@${commit}/${path}`,
      signal,
      timeoutMs,
    );
  } catch (cause) {
    throw Object.assign(
      translatableError(msg("It could not be downloaded. Check your connection and try again.")),
      { cause },
    );
  }
}

/** Downloads one theme file and returns its JSON, still unvalidated. */
export async function fetchGalleryThemeFile(
  commit: string,
  id: string,
  signal: AbortSignal,
): Promise<unknown> {
  const text = await (await requestFile(commit, `themes/${id}.json`, signal)).text();
  if (text.length > MAX_THEME_FILE_LENGTH) {
    throw translatableError(msg("This theme file is too large."));
  }
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw Object.assign(translatableError(msg("This theme file is damaged.")), { cause });
  }
}

/** Downloads a theme's wallpaper. The type comes from the file name, never from the response. */
export async function fetchGalleryBackground(
  commit: string,
  id: string,
  background: NonNullable<GalleryEntry["background"]>,
  signal: AbortSignal,
): Promise<Blob> {
  const response = await requestFile(
    commit,
    `themes/${id}.${background.extension}`,
    signal,
    BACKGROUND_TIMEOUT_MS,
  );
  const bytes = await response.arrayBuffer();
  return new Blob([bytes], { type: BACKGROUND_MIME_TYPES[background.extension] ?? "image/png" });
}

/** The website's screenshot of a theme in one appearance. */
export function galleryScreenshotUrl(id: string, appearance: ThemeAppearance): string {
  return `${GALLERY_SITE_URL}/shots/${id}-${appearance}.png`;
}
