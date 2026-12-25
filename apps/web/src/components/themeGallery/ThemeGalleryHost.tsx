/**
 * The theme gallery's place in the app: the root-level host, and the two ways in, from Settings
 * and from the command palette. The gallery itself loads on first use.
 *
 * @author Braydon (Rainnny)
 */
import { T, useGT } from "gt-react";
import { PaletteIcon, StoreIcon } from "lucide-react";
import { lazy, Suspense } from "react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../CommandPalette.logic";
import { Button } from "../ui/button";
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

/** Opens the gallery from Settings > Appearance. */
export function BrowseThemesButton() {
  return (
    <Button size="xs" variant="outline" onClick={openThemeGallery}>
      <StoreIcon />
      <T>Browse themes</T>
    </Button>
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
