/**
 * The way into the theme gallery from Settings > Appearance.
 *
 * @author Braydon (Rainnny)
 */
import { T } from "gt-react";
import { StoreIcon } from "lucide-react";

import { SettingsSearchTarget } from "../settings/settingsLayout";
import { Button } from "../ui/button";
import { openThemeGallery } from "./galleryStore";
import { THEME_GALLERY_SEARCH_ITEMS } from "./search";

/** Opens the gallery. Settings search scrolls to this button. */
export function BrowseThemesButton() {
  return (
    <SettingsSearchTarget id={THEME_GALLERY_SEARCH_ITEMS[0].id}>
      <Button size="xs" variant="outline" onClick={openThemeGallery}>
        <StoreIcon />
        <T>Browse themes</T>
      </Button>
    </SettingsSearchTarget>
  );
}
