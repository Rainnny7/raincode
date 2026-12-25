/**
 * What the gallery's buttons do, with every failure reported as a toast.
 *
 * @author Braydon (Rainnny)
 */
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { msg, useMessages } from "gt-react";

import { getRenderedAppearance, useTheme } from "../../hooks/useTheme";
import type { MessageResolver } from "../../i18n/messages";
import { getCustomThemes, type ThemeDefinition } from "../../themePalette";
import { notifyThemeSaveFailure } from "../CommandPaletteThemeItems";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { galleryThemeId } from "./galleryBackground";
import { useGalleryCatalog } from "./galleryCatalog";
import {
  activateGalleryTheme,
  downloadGalleryTheme,
  installGalleryTheme,
  type GalleryDownload,
} from "./galleryInstalls";
import { endGalleryPreview, startGalleryPreview } from "./galleryPreview";
import type { GalleryEntry } from "./gallerySource";
import { useGalleryStore } from "./galleryStore";

// Only the latest click may take over the app when several downloads are running.
let latestPreview = 0;

function nextPreviewRequest(): number {
  latestPreview += 1;
  return latestPreview;
}

function notifyFailure(m: MessageResolver, title: string, cause: unknown) {
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title,
      description: thrownErrorMessage(cause, m) ?? undefined,
    }),
  );
}

function download(entry: GalleryEntry, m: MessageResolver): Promise<GalleryDownload> {
  const commit = useGalleryCatalog.getState().listing?.commit ?? "main";
  return downloadGalleryTheme(entry, commit, m);
}

/** Saves a download and reports problems. Null when nothing was installed. */
async function save(
  downloaded: GalleryDownload,
  m: MessageResolver,
): Promise<ThemeDefinition | null> {
  try {
    const { theme, backgroundMissing } = await installGalleryTheme(downloaded);
    if (backgroundMissing) {
      toastManager.add(
        stackedThreadToast({
          type: "warning",
          title: m(msg`${{ label: theme.label }} was installed without its background image`),
          description: m(
            msg("The image could not be downloaded or stored. Update the theme to try again."),
          ),
        }),
      );
    }
    return theme;
  } catch (cause) {
    notifyFailure(m, m(msg("The theme could not be installed")), cause);
    return null;
  }
}

/** Preview, install, use and keep. */
export function useGalleryActions() {
  const messages = useMessages();
  const { setThemeHalf } = useTheme();

  const preview = async (entry: GalleryEntry) => {
    const request = nextPreviewRequest();
    try {
      const downloaded = await download(entry, messages);
      const { isOpen, preview: running } = useGalleryStore.getState();
      if (request !== latestPreview || !isOpen || running !== null) downloaded.cancel();
      else startGalleryPreview(downloaded, getRenderedAppearance());
    } catch (cause) {
      notifyFailure(messages, messages(msg("The theme could not be previewed")), cause);
    }
  };

  const install = async (entry: GalleryEntry) => {
    try {
      await save(await download(entry, messages), messages);
    } catch (cause) {
      notifyFailure(messages, messages(msg("The theme could not be installed")), cause);
    }
  };

  const activate = (theme: ThemeDefinition) => {
    if (!activateGalleryTheme(theme, setThemeHalf)) notifyThemeSaveFailure(messages);
  };

  const use = (entry: GalleryEntry) => {
    const theme = getCustomThemes().find((candidate) => candidate.id === galleryThemeId(entry.id));
    if (theme) activate(theme);
  };

  /** Installs the previewed theme and switches to it. The preview stays up if saving fails. */
  const keep = async (downloaded: GalleryDownload) => {
    await downloaded.background;
    // Reverted while the background image was still downloading.
    if (useGalleryStore.getState().preview?.download !== downloaded) return;
    const theme = await save(downloaded, messages);
    if (theme === null) return;
    activate(theme);
    endGalleryPreview();
  };

  return { preview, install, use, keep };
}
