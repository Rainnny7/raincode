/**
 * Whether the theme gallery is open and which theme is being tried on the app.
 * Small on purpose: the command palette and Settings import it without loading the gallery.
 *
 * @author Braydon (Rainnny)
 */
import { create } from "zustand";

import type { ThemeAppearance } from "../../themePalette";
import type { GalleryDownload } from "./galleryInstalls";

/** A theme shown on the whole app but not saved. */
export interface GalleryPreview {
  readonly download: GalleryDownload;
  readonly appearance: ThemeAppearance;
  /** The appearances the theme offers. */
  readonly modes: ReadonlyArray<ThemeAppearance>;
  /** The theme's background image, which arrives after its colors. */
  readonly background: "none" | "loading" | "shown" | "failed";
}

interface GalleryStore {
  readonly isOpen: boolean;
  /** Set for good on the first opening, so the closing animation can play. */
  readonly isLoaded: boolean;
  readonly preview: GalleryPreview | null;
}

/** Session state only: a reload always starts closed and without a preview. */
export const useGalleryStore = create<GalleryStore>(() => ({
  isOpen: false,
  isLoaded: false,
  preview: null,
}));

/** Opens the gallery from anywhere. During a preview the gallery is already waiting behind it. */
export function openThemeGallery(): void {
  useGalleryStore.setState({ isOpen: true, isLoaded: true });
}
