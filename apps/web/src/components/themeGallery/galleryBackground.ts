/**
 * Shows the wallpaper of a gallery theme through `--theme-background-image`, the same variable
 * published environment themes use. Loaded at startup by `themeBackground.ts`, so it stays small
 * and must not import `themePalette.ts`, which would be a cycle.
 *
 * @author Braydon (Rainnny)
 */
import {
  listStoredBackgrounds,
  readStoredBackground,
  writeStoredBackground,
} from "./galleryDatabase";

const THEME_BACKGROUND_VARIABLE = "--theme-background-image";
const GALLERY_THEME_ID_PREFIX = "gallery-";
const MAX_THEME_ID_LENGTH = 48;

let requestedThemeId: string | undefined;
let objectUrl: string | null = null;

function show(image: Blob | null): void {
  const previousUrl = objectUrl;
  const { style } = document.documentElement;
  if (image !== null) {
    objectUrl = URL.createObjectURL(image);
    style.setProperty(THEME_BACKGROUND_VARIABLE, `url("${objectUrl}")`);
  } else if (previousUrl !== null) {
    // Only our own image is cleared: an environment theme sets the same variable.
    objectUrl = null;
    style.removeProperty(THEME_BACKGROUND_VARIABLE);
  }
  if (previousUrl !== null) URL.revokeObjectURL(previousUrl);
}

/** The id a gallery theme is installed under, apart from built-in and hand-imported themes. */
export function galleryThemeId(id: string): string {
  const themeId = `${GALLERY_THEME_ID_PREFIX}${id}`;
  if (themeId.length <= MAX_THEME_ID_LENGTH) return themeId;
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) >>> 0;
  return `${themeId.slice(0, MAX_THEME_ID_LENGTH - 8)}-${hash.toString(36)}`;
}

/** Shows the wallpaper saved for `themeId`, or removes the gallery wallpaper on screen. */
export function applyGalleryBackground(themeId: string | undefined): void {
  if (themeId === requestedThemeId) return;
  requestedThemeId = themeId;
  show(null);
  if (!themeId?.startsWith(GALLERY_THEME_ID_PREFIX)) return;
  void readStoredBackground(themeId).then(
    (image) => {
      if (requestedThemeId === themeId && image !== null) show(image);
    },
    // Without its wallpaper the theme still has its colors.
    () => undefined,
  );
}

/** Shows an unsaved wallpaper during a preview. Applying any theme replaces it. */
export function showGalleryPreviewBackground(image: Blob | null): void {
  requestedThemeId = undefined;
  show(image);
}

/** Saves an installed theme's wallpaper and shows it at once if that theme is on screen. */
export async function saveGalleryBackground(themeId: string, image: Blob | null): Promise<void> {
  await writeStoredBackground(themeId, image);
  if (requestedThemeId === themeId) show(image);
}

/** Deletes wallpapers whose theme is no longer installed. */
export async function pruneGalleryBackgrounds(
  isInstalled: (themeId: string) => boolean,
): Promise<void> {
  for (const themeId of await listStoredBackgrounds()) {
    if (!isInstalled(themeId)) await writeStoredBackground(themeId, null);
  }
}
