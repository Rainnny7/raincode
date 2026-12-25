/**
 * The list of gallery themes and the small summary each card shows.
 * The list costs one request; summaries come from the theme files, read a few at a time and
 * cached by version, so later visits download only what changed.
 *
 * @author Braydon (Rainnny)
 */
import * as Schema from "effect/Schema";
import { create } from "zustand";

import { parseThemeFile, type ThemeDefinition } from "../../themePalette";
import { getThemeCardDefinition } from "../settings/ThemePreviewCircles";
import { readStoredCatalog, writeStoredCatalog } from "./galleryDatabase";
import {
  fetchGalleryListing,
  fetchGalleryThemeFile,
  GalleryListing,
  type GalleryEntry,
} from "./gallerySource";

const LISTING_MAX_AGE_MS = 15 * 60_000;
const CONCURRENT_DOWNLOADS = 8;
const PUBLISH_INTERVAL_MS = 150;

const PreviewColors = Schema.Struct({
  sidebar: Schema.String,
  canvas: Schema.String,
  surface: Schema.String,
  accentSurface: Schema.String,
  accent: Schema.String,
  messageSurface: Schema.String,
  messageAction: Schema.String,
});

/** What a card shows about a theme without holding the whole theme file. */
export const GallerySummary = Schema.Struct({
  sha: Schema.NullOr(Schema.String),
  name: Schema.String,
  author: Schema.NullOr(Schema.String),
  description: Schema.NullOr(Schema.String),
  previews: Schema.Array(
    Schema.Struct({ mode: Schema.Literals(["light", "dark"]), colors: PreviewColors }),
  ),
});
export type GallerySummary = typeof GallerySummary.Type;

const StoredCatalog = Schema.Struct({
  listing: GalleryListing,
  summaries: Schema.Record(Schema.String, GallerySummary),
});
const decodeStoredCatalog = Schema.decodeUnknownSync(StoredCatalog);

interface CatalogState {
  readonly listing: GalleryListing | null;
  readonly summaries: Readonly<Record<string, GallerySummary>>;
  /** Themes this version of the app cannot read. Not cached, because an app update may read them. */
  readonly unreadable: ReadonlySet<string>;
  readonly status: "loading" | "ready" | "failed";
}

/** Shared by the gallery's cards; kept for the session so reopening is instant. */
export const useGalleryCatalog = create<CatalogState>(() => ({
  listing: null,
  summaries: {},
  unreadable: new Set(),
  status: "loading",
}));

function textField(file: unknown, field: "author" | "description", maxLength: number) {
  const value = (file as Record<string, unknown>)[field];
  return typeof value === "string" && value.trim() ? value.trim().slice(0, maxLength) : null;
}

function summarize(entry: GalleryEntry, file: unknown, theme: ThemeDefinition): GallerySummary {
  return {
    sha: entry.sha,
    name: theme.label,
    author: textField(file, "author", 60),
    description: textField(file, "description", 300),
    previews: getThemeCardDefinition(theme).previews,
  };
}

async function loadSummaries(listing: GalleryListing, signal: AbortSignal): Promise<void> {
  const { summaries: known, unreadable: knownUnreadable } = useGalleryCatalog.getState();
  const queue = listing.entries.filter(({ id, sha }) => {
    const summary = known[id];
    return (summary === undefined || summary.sha !== sha) && !knownUnreadable.has(id);
  });
  if (queue.length === 0) return;

  let found: Record<string, GallerySummary> = {};
  let unreadable: string[] = [];
  let publishedAt = performance.now();
  // Each publish re-filters the whole grid, so results are grouped.
  const publish = () => {
    const summaries = found;
    const failed = unreadable;
    found = {};
    unreadable = [];
    publishedAt = performance.now();
    useGalleryCatalog.setState((state) => ({
      summaries: { ...state.summaries, ...summaries },
      unreadable: failed.length > 0 ? new Set([...state.unreadable, ...failed]) : state.unreadable,
    }));
  };
  const next = queue.values();
  const worker = async () => {
    for (const entry of next) {
      if (signal.aborted) return;
      let file: unknown;
      try {
        file = await fetchGalleryThemeFile(listing.commit, entry.id, signal);
      } catch {
        // The card keeps its id as its name, and the next visit tries again.
        continue;
      }
      try {
        found[entry.id] = summarize(entry, file, parseThemeFile(file));
      } catch {
        unreadable.push(entry.id);
      }
      if (performance.now() - publishedAt >= PUBLISH_INTERVAL_MS) publish();
    }
  };
  await Promise.all(Array.from({ length: CONCURRENT_DOWNLOADS }, worker));
  publish();

  // Themes that left the gallery drop out of the cache here.
  const { summaries } = useGalleryCatalog.getState();
  const current = Object.fromEntries(
    listing.entries.flatMap(({ id }) => {
      const summary = summaries[id];
      return summary === undefined ? [] : [[id, summary] as const];
    }),
  );
  await writeStoredCatalog({ listing, summaries: current });
}

async function restoreCatalog(): Promise<void> {
  try {
    const { listing, summaries } = decodeStoredCatalog(await readStoredCatalog());
    if (useGalleryCatalog.getState().listing === null) {
      useGalleryCatalog.setState({ listing, summaries });
    }
  } catch {
    // Missing, blocked or from another version: the gallery downloads it again.
  }
}

/** Loads the gallery, showing the cached copy first. Safe to call each time it opens. */
export async function loadGalleryCatalog(signal: AbortSignal): Promise<void> {
  useGalleryCatalog.setState({ status: "loading" });
  if (useGalleryCatalog.getState().listing === null) await restoreCatalog();
  if (signal.aborted) return;

  let { listing } = useGalleryCatalog.getState();
  if (listing === null || Date.now() - listing.fetchedAt > LISTING_MAX_AGE_MS) {
    try {
      listing = await fetchGalleryListing(signal, { allowWebsite: listing === null });
    } catch {
      if (!signal.aborted) useGalleryCatalog.setState({ status: "failed" });
      return;
    }
    if (signal.aborted) return;
    useGalleryCatalog.setState({ listing });
    void writeStoredCatalog({
      listing,
      summaries: useGalleryCatalog.getState().summaries,
    }).catch(() => undefined);
  }
  useGalleryCatalog.setState({ status: "ready" });
  await loadSummaries(listing, signal).catch(() => undefined);
}
