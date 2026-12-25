/**
 * The theme gallery's place in the app: the root-level host, and the way in from the command
 * palette. The gallery itself loads on first use.
 *
 * @author Braydon (Rainnny)
 */
import { useGT } from "gt-react";
import { PaletteIcon } from "lucide-react";
import { lazy, Suspense } from "react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../CommandPalette.logic";
import { openThemeGallery, useGalleryStore } from "./galleryStore";

const ThemeGallery = lazy(() =>
  import("./ThemeGallery").then((module) => ({ default: module.ThemeGallery })),
);

/** Hosted once at the root, so a preview survives navigation. */
export function ThemeGalleryHost() {
  const isLoaded = useGalleryStore((store) => store.isLoaded);
  if (!isLoaded) return null;
  return (
    <Suspense fallback={null}>
      <ThemeGallery />
    </Suspense>
  );
}

/** The command palette's way into the gallery. */
export function useBrowseThemesItem(): CommandPaletteActionItem {
  const gt = useGT();
  return {
    kind: "action",
    value: "action:browse-themes",
    searchTerms: ["browse themes", "theme gallery", "community themes", "install theme"],
    title: gt`Browse themes`,
    icon: <PaletteIcon className={ITEM_ICON_CLASS} />,
    run: async () => openThemeGallery(),
  };
}
