/**
 * The gallery dialog's content: search, filters and the grid of themes.
 *
 * @author Braydon (Rainnny)
 */
import { useGT, T, plural, part } from "gt-react";
import { MoonIcon, PaletteIcon, SearchIcon, StarIcon, SunIcon } from "lucide-react";
import { useDeferredValue, useState } from "react";

import { useCustomThemes } from "../../hooks/useCustomThemes";
import { useTheme } from "../../hooks/useTheme";
import { getThemeDefinition, type ThemeAppearance } from "../../themePalette";
import { Alert, AlertAction, AlertDescription } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { DialogPanel } from "../ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Spinner } from "../ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { GalleryCard } from "./GalleryCard";
import { loadGalleryCatalog, useGalleryCatalog } from "./galleryCatalog";
import {
  galleryInstallOf,
  isGalleryThemeEdited,
  useGalleryFavorites,
  useGalleryInstallRecords,
  type GalleryInstall,
} from "./galleryInstalls";
import type { GalleryEntry } from "./gallerySource";
import { ReplaceEditedThemeDialog } from "./ReplaceEditedThemeDialog";
import { useGalleryActions } from "./useGalleryActions";

/** What the grid is narrowed to. */
export interface GalleryFilter {
  readonly query: string;
  readonly view: "all" | "favorites" | "installed";
  readonly appearance: ThemeAppearance | "any";
}

/** Everything in the gallery. */
export const INITIAL_GALLERY_FILTER: GalleryFilter = {
  query: "",
  view: "all",
  appearance: "any",
};

function retryLoading() {
  void loadGalleryCatalog(new AbortController().signal);
}

/** Search, filters and grid. The filter lives in the parent, which outlasts a preview. */
export function GalleryBrowser({
  filter,
  onFilterChange,
}: {
  filter: GalleryFilter;
  onFilterChange: (filter: GalleryFilter) => void;
}) {
  const gt = useGT();
  const { listing, summaries, unreadable, status } = useGalleryCatalog();
  const customThemes = useCustomThemes();
  const records = useGalleryInstallRecords();
  const { favorites, toggleFavorite } = useGalleryFavorites();
  const { theme, themeHalves, resolvedTheme } = useTheme();
  const { preview, install, use } = useGalleryActions();
  const [editedUpdate, setEditedUpdate] = useState<GalleryEntry | null>(null);
  // Typing stays responsive while 300 cards are filtered.
  const { query, view, appearance } = useDeferredValue(filter);

  const activeThemeId = themeHalves?.[resolvedTheme] ?? getThemeDefinition(theme)?.id;
  const installs = new Map<string, GalleryInstall>();
  for (const entry of listing?.entries ?? []) {
    const installed = galleryInstallOf(entry, customThemes, records);
    if (installed) installs.set(entry.id, installed);
  }
  const updateCount = [...installs.values()].filter(
    (installed) => installed.updateAvailable,
  ).length;

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visible = (listing?.entries ?? []).filter(({ id }) => {
    if (view === "favorites" && !favorites.includes(id)) return false;
    if (view === "installed" && !installs.has(id)) return false;
    const summary = summaries[id];
    if (
      appearance !== "any" &&
      !summary?.previews.some((candidate) => candidate.mode === appearance)
    ) {
      return false;
    }
    if (words.length === 0) return true;
    const text = [id, summary?.name, summary?.author, summary?.description].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });

  const update = async (entry: GalleryEntry) => {
    if (isGalleryThemeEdited(entry)) setEditedUpdate(entry);
    else await install(entry);
  };

  return (
    <>
      <div className="flex flex-col gap-2 px-6 pb-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="min-w-0 sm:min-w-56 sm:flex-1">
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              aria-label={gt`Search the theme gallery`}
              onChange={(event) => onFilterChange({ ...filter, query: event.currentTarget.value })}
              onKeyDown={(event) => {
                if (event.key !== "Escape" || !filter.query || event.nativeEvent.isComposing)
                  return;
                event.preventDefault();
                event.stopPropagation();
                onFilterChange({ ...filter, query: "" });
              }}
              placeholder={gt`Search by name or author...`}
              role="searchbox"
              type="text"
              value={filter.query}
            />
          </InputGroup>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            aria-label={gt`Show themes`}
            value={[filter.view]}
            onValueChange={([value]) => {
              if (value === "all" || value === "favorites" || value === "installed") {
                onFilterChange({ ...filter, view: value });
              }
            }}
          >
            <ToggleGroupItem value="all">{gt({
              context: "filter, every theme",
            })`All`}</ToggleGroupItem>
            <ToggleGroupItem value="favorites">
              <T context="filter, starred themes">Favorites</T>
            </ToggleGroupItem>
            <ToggleGroupItem value="installed">
              <T context="filter, themes already installed">Installed</T>
              {updateCount > 0 ? (
                <Badge
                  aria-label={gt`${plural(
                    { count: updateCount },
                    {
                      one: part`${{ count: updateCount }} update available`,
                      other: part`${{ count: updateCount }} updates available`,
                    },
                  )}`}
                  size="sm"
                  variant="info"
                >
                  {updateCount}
                </Badge>
              ) : null}
            </ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup
            aria-label={gt`Appearance`}
            value={[filter.appearance]}
            onValueChange={([value]) => {
              if (value === "any" || value === "light" || value === "dark") {
                onFilterChange({ ...filter, appearance: value });
              }
            }}
          >
            <ToggleGroupItem value="any">
              {gt({ context: "filter, light and dark themes alike" })`Any`}
            </ToggleGroupItem>
            <ToggleGroupItem value="light">
              <SunIcon />
              {gt({ context: "light appearance" })`Light`}
            </ToggleGroupItem>
            <ToggleGroupItem value="dark">
              <MoonIcon />
              {gt({ context: "dark appearance" })`Dark`}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        <p className="text-muted-foreground text-xs tabular-nums" role="status">
          {listing
            ? gt`${plural(
                { count: visible.length },
                {
                  one: part`${{ count: visible.length }} theme`,
                  other: part`${{ count: visible.length }} themes`,
                },
              )}`
            : null}
        </p>
      </div>

      <DialogPanel scrollFade={false}>
        {status === "failed" && listing ? (
          <Alert variant="warning" size="compact" role="status">
            <AlertDescription>
              <T>The gallery could not be reached. This is the list from your last visit.</T>
            </AlertDescription>
            <AlertAction>
              <Button size="xs" variant="outline" onClick={retryLoading}>
                <T>Try again</T>
              </Button>
            </AlertAction>
          </Alert>
        ) : null}

        {listing === null && status === "failed" ? (
          <Empty size="compact">
            <EmptyMedia variant="icon">
              <PaletteIcon />
            </EmptyMedia>
            <EmptyHeader>
              <EmptyTitle>
                <T>The gallery could not be loaded</T>
              </EmptyTitle>
              <EmptyDescription>
                <T>Check your connection. Your installed themes still work.</T>
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" variant="outline" onClick={retryLoading}>
                <T>Try again</T>
              </Button>
            </EmptyContent>
          </Empty>
        ) : listing === null ? (
          <div className="flex min-h-64 items-center justify-center gap-2 text-muted-foreground text-sm">
            <Spinner size="md" /> <T>Loading themes...</T>
          </div>
        ) : visible.length === 0 ? (
          <Empty size="compact">
            <EmptyMedia variant="icon">
              {view === "favorites" ? <StarIcon /> : <PaletteIcon />}
            </EmptyMedia>
            <EmptyHeader>
              <EmptyTitle>
                {view === "favorites" && favorites.length === 0 ? (
                  <T>No favorites yet</T>
                ) : view === "installed" && installs.size === 0 ? (
                  <T>No gallery themes installed</T>
                ) : (
                  <T>No themes match</T>
                )}
              </EmptyTitle>
              <EmptyDescription>
                {view === "favorites" && favorites.length === 0 ? (
                  <T>Star a theme to find it here again. Favorites stay on this device.</T>
                ) : view === "installed" && installs.size === 0 ? (
                  <T>Themes you install from the gallery show up here.</T>
                ) : (
                  <T>Try another search or filter.</T>
                )}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-3">
            {visible.map((entry) => {
              const summary = summaries[entry.id];
              const installed = installs.get(entry.id);
              return (
                <GalleryCard
                  key={entry.id}
                  appearance={appearance === "any" ? resolvedTheme : appearance}
                  entry={entry}
                  installState={
                    installed === undefined
                      ? "none"
                      : installed.updateAvailable
                        ? "outdated"
                        : "current"
                  }
                  isFavorite={favorites.includes(entry.id)}
                  isInUse={installed !== undefined && installed.theme.id === activeThemeId}
                  isUnreadable={unreadable.has(entry.id)}
                  onInstall={install}
                  onPreview={preview}
                  onToggleFavorite={toggleFavorite}
                  onUpdate={update}
                  onUse={use}
                  summary={summary}
                />
              );
            })}
          </div>
        )}
      </DialogPanel>

      <ReplaceEditedThemeDialog
        name={editedUpdate ? (summaries[editedUpdate.id]?.name ?? editedUpdate.id) : null}
        onCancel={() => setEditedUpdate(null)}
        onReplace={() => {
          if (editedUpdate) void install(editedUpdate);
          setEditedUpdate(null);
        }}
      />
    </>
  );
}
