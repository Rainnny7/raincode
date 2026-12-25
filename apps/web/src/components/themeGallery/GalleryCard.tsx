/**
 * One theme in the gallery grid: its screenshot, who made it, and what can be done with it.
 *
 * @author Braydon (Rainnny)
 */
import { humanizeThemeName } from "@t3tools/shared/vscodeThemeImport";
import { T, useGT, Var } from "gt-react";
import { CheckIcon, MoonIcon, StarIcon, SunIcon } from "lucide-react";
import { memo, useState } from "react";

import { observeIntersection } from "../../lib/observeIntersection";
import { cn } from "../../lib/utils";
import type { ThemeAppearance } from "../../themePalette";
import { ThemeWireframe } from "../settings/ThemeWireframe";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import type { GallerySummary } from "./galleryCatalog";
import { returnToPreviewedCard } from "./galleryPreview";
import { galleryScreenshotUrl, type GalleryEntry } from "./gallerySource";

// Screenshots are 1-2 MB, so a card scrolled past quickly never starts its download.
const SCREENSHOT_DELAY_MS = 150;
const SCREENSHOT_MARGIN = "300px";

function Screenshot({
  id,
  appearance,
  summary,
}: {
  id: string;
  appearance: ThemeAppearance;
  summary: GallerySummary;
}) {
  const [state, setState] = useState<"waiting" | "loading" | "shown" | "failed">("waiting");
  const loadWhenNear = (node: HTMLElement | null) => {
    if (node === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The card, because the browser skips layout of the content of cards that are off screen.
    const unobserve = observeIntersection(
      node.closest("article") ?? node,
      (entry) => {
        clearTimeout(timer);
        if (entry.isIntersecting) {
          timer = setTimeout(
            () => setState((current) => (current === "waiting" ? "loading" : current)),
            SCREENSHOT_DELAY_MS,
          );
        } else {
          setState((current) => (current === "loading" ? "waiting" : current));
        }
      },
      { root: node.closest("[data-slot=scroll-area-viewport]"), rootMargin: SCREENSHOT_MARGIN },
    );
    return () => {
      clearTimeout(timer);
      unobserve();
    };
  };
  const colors = summary.previews.find((candidate) => candidate.mode === appearance)?.colors;

  return (
    <span ref={loadWhenNear} className="absolute inset-0">
      {colors && state !== "shown" ? (
        <ThemeWireframe className="h-full rounded-none border-0" panes={[{ colors }]} />
      ) : null}
      {state === "loading" || state === "shown" ? (
        <img
          alt=""
          className={cn(
            "absolute inset-0 size-full object-cover object-top",
            state === "loading" && "opacity-0",
          )}
          decoding="async"
          referrerPolicy="no-referrer"
          src={galleryScreenshotUrl(id, appearance)}
          onError={() => setState("failed")}
          onLoad={() => setState("shown")}
        />
      ) : null}
    </span>
  );
}

/** Memoized: the grid re-renders as summaries arrive and on every search keystroke. */
export const GalleryCard = memo(function GalleryCard({
  entry,
  summary,
  appearance,
  installState,
  isFavorite,
  isInUse,
  isUnreadable,
  onPreview,
  onInstall,
  onUpdate,
  onUse,
  onToggleFavorite,
}: {
  entry: GalleryEntry;
  /** Missing until the theme file has been read. */
  summary: GallerySummary | undefined;
  /** The appearance to picture, if the theme has it. */
  appearance: ThemeAppearance;
  installState: "none" | "current" | "outdated";
  isFavorite: boolean;
  isInUse: boolean;
  /** This version of the app cannot parse the theme. */
  isUnreadable: boolean;
  onPreview: (entry: GalleryEntry) => Promise<void>;
  onInstall: (entry: GalleryEntry) => Promise<void>;
  onUpdate: (entry: GalleryEntry) => Promise<void>;
  onUse: (entry: GalleryEntry) => void;
  onToggleFavorite: (id: string) => void;
}) {
  const gt = useGT();
  const [pending, setPending] = useState<"preview" | "install" | null>(null);
  const name = summary?.name ?? humanizeThemeName(entry.id);
  const modes = summary?.previews.map((candidate) => candidate.mode) ?? [];
  const pictured = modes.includes(appearance) ? appearance : modes[0];
  const isBusy = pending !== null;

  const run = async (kind: "preview" | "install", action: typeof onPreview) => {
    setPending(kind);
    await action(entry);
    setPending(null);
  };

  return (
    <article
      ref={(node) => returnToPreviewedCard(entry.id, node)}
      aria-label={name}
      className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border/70 bg-card/60 [contain-intrinsic-block-size:auto_19rem] [content-visibility:auto]"
    >
      <div className="relative aspect-[8/5] overflow-hidden border-border/60 border-b bg-muted">
        {summary && pictured ? (
          <Screenshot key={pictured} appearance={pictured} id={entry.id} summary={summary} />
        ) : null}
        {isInUse ? (
          <div className="absolute start-2 top-2">
            <Badge>
              <CheckIcon />
              <T context="badge on the theme the app is using">In use</T>
            </Badge>
          </div>
        ) : null}
        <div className="absolute end-2 top-2">
          <Button
            aria-label={
              isFavorite ? gt`Remove ${{ name }} from favorites` : gt`Add ${{ name }} to favorites`
            }
            aria-pressed={isFavorite}
            size="icon-xs"
            variant="overlay"
            onClick={() => onToggleFavorite(entry.id)}
          >
            <StarIcon className={cn(isFavorite && "fill-current")} />
          </Button>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="flex min-w-0 items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-medium text-sm">{name}</h3>
            <p className="truncate text-muted-foreground text-xs">
              {summary?.author ? (
                <T>
                  by <Var>{summary.author}</Var>
                </T>
              ) : (
                " "
              )}
            </p>
          </div>
          <span className="flex h-5 shrink-0 items-center gap-1 text-muted-foreground">
            {modes.includes("light") ? (
              <SunIcon aria-label={gt`Light mode`} className="size-3.5" role="img" />
            ) : null}
            {modes.includes("dark") ? (
              <MoonIcon aria-label={gt`Dark mode`} className="size-3.5" role="img" />
            ) : null}
          </span>
        </div>
        <p className="line-clamp-2 min-h-8 text-muted-foreground text-xs leading-4">
          {isUnreadable ? (
            <T>This theme does not work with this version of T3 Code.</T>
          ) : (
            summary?.description
          )}
        </p>
        <div className="mt-auto flex flex-wrap items-center justify-end gap-1.5">
          <Button
            aria-label={gt`Preview ${{ name }}`}
            disabled={isBusy || isUnreadable}
            size="xs"
            variant="outline"
            onClick={() => void run("preview", onPreview)}
          >
            {pending === "preview" ? <Spinner /> : null}
            {gt({ context: "button, tries a theme on" })`Preview`}
          </Button>
          {installState !== "none" && !isInUse ? (
            <Button
              aria-label={gt`Use ${{ name }}`}
              disabled={isBusy}
              size="xs"
              variant="outline"
              onClick={() => onUse(entry)}
            >
              {gt({ context: "button, switches to an installed theme" })`Use`}
            </Button>
          ) : null}
          {installState !== "current" ? (
            <Button
              aria-label={
                installState === "outdated" ? gt`Update ${{ name }}` : gt`Install ${{ name }}`
              }
              disabled={isBusy || isUnreadable}
              size="xs"
              onClick={() =>
                void run("install", installState === "outdated" ? onUpdate : onInstall)
              }
            >
              {pending === "install" ? <Spinner /> : null}
              {installState === "outdated" ? gt`Update` : gt`Install`}
            </Button>
          ) : null}
        </div>
      </div>
    </article>
  );
});
