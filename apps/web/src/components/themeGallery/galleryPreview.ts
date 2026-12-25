/**
 * Trying a gallery theme on the whole app. Only the page is painted: nothing is stored, so a
 * reload always comes back to the saved theme.
 *
 * @author Braydon (Rainnny)
 */
import { flushSync } from "react-dom";

import {
  getThemeSnapshot,
  refreshTheme,
  subscribeRenderedAppearance,
  syncBrowserChromeTheme,
} from "../../hooks/useTheme";
import {
  applyThemeColorPreview,
  getThemeColorsForMode,
  getThemeModes,
  getThemePreviewAppearance,
  type ThemeAppearance,
} from "../../themePalette";
import { useThemeEditorStore } from "../settings/themeEditorStore";
import { showGalleryPreviewBackground } from "./galleryBackground";
import type { GalleryDownload } from "./galleryInstalls";
import { openThemeGallery, useGalleryStore } from "./galleryStore";

let stopWatching: (() => void) | null = null;
let backgroundImage: Blob | null = null;
let returnTargetId: string | null = null;

function savedChoice(): string {
  const { theme, themeHalves, appearanceMode } = getThemeSnapshot();
  return JSON.stringify([theme, themeHalves, appearanceMode]);
}

/** Forgets the preview and closes the gallery without repainting. True when there was one. */
function clearPreview(): boolean {
  if (stopWatching === null) return false;
  stopWatching();
  stopWatching = null;
  backgroundImage = null;
  showGalleryPreviewBackground(null);
  useGalleryStore.getState().preview?.download.cancel();
  useGalleryStore.setState({ preview: null, isOpen: false });
  return true;
}

/** Puts the saved theme back and closes the gallery. Does nothing when no preview is running. */
export function endGalleryPreview(): void {
  if (clearPreview()) refreshTheme();
}

function watchForReplacement(): () => void {
  const choice = savedChoice();
  const unsubscribeTheme = subscribeRenderedAppearance(() => {
    if (getThemePreviewAppearance() === null) clearPreview();
    // Picking another theme leaves the preview painted over it, so the pick would look ignored.
    else if (savedChoice() !== choice) endGalleryPreview();
  });
  const unsubscribeEditor = useThemeEditorStore.subscribe(({ session }) => {
    if (session !== null) endGalleryPreview();
  });
  return () => {
    unsubscribeTheme();
    unsubscribeEditor();
  };
}

function paint({ theme }: GalleryDownload, appearance: ThemeAppearance): void {
  applyThemeColorPreview(
    getThemeColorsForMode(theme, appearance) ?? theme.colors,
    appearance,
    theme.syntax,
    theme.css,
  );
  showGalleryPreviewBackground(backgroundImage);
  syncBrowserChromeTheme();
}

/** Shows a downloaded theme on the whole app. Throws, with the saved theme back, if it fails. */
export function startGalleryPreview(download: GalleryDownload, preferred: ThemeAppearance): void {
  clearPreview();
  // The closing editor puts the saved theme back, which has to happen before this one is painted.
  flushSync(() => useThemeEditorStore.getState().closeThemeEditor());
  const modes = getThemeModes(download.theme);
  const appearance = modes.includes(preferred) ? preferred : (modes[0] ?? preferred);
  try {
    paint(download, appearance);
  } catch (cause) {
    showGalleryPreviewBackground(null);
    refreshTheme();
    throw cause;
  }
  const background = download.entry.background === null ? "none" : "loading";
  useGalleryStore.setState({
    isOpen: true,
    preview: { download, appearance, modes, background },
  });
  stopWatching = watchForReplacement();
  if (background === "none") return;
  void download.background.then((image) => {
    const { preview } = useGalleryStore.getState();
    if (preview?.download !== download) return;
    useGalleryStore.setState({
      preview: { ...preview, background: image === null ? "failed" : "shown" },
    });
    backgroundImage = image;
    showGalleryPreviewBackground(image);
  });
}

/** Puts the saved theme back and returns to the gallery. */
export function revertGalleryPreview(): void {
  returnTargetId = useGalleryStore.getState().preview?.download.entry.id ?? null;
  endGalleryPreview();
  openThemeGallery();
}

/** Scrolls back to the theme whose preview was just reverted, once, as its card mounts. */
export function returnToPreviewedCard(id: string, card: HTMLElement | null): void {
  if (card === null || id !== returnTargetId) return;
  returnTargetId = null;
  card.scrollIntoView({ block: "center" });
}

/** Switches a running preview between light and dark without touching the saved appearance. */
export function setGalleryPreviewAppearance(appearance: ThemeAppearance): void {
  const { preview } = useGalleryStore.getState();
  if (preview === null) return;
  try {
    paint(preview.download, appearance);
    useGalleryStore.setState({ preview: { ...preview, appearance } });
  } catch {
    endGalleryPreview();
  }
}
