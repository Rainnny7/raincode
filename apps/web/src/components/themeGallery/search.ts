/**
 * The theme gallery's entry in Settings search.
 *
 * @author Braydon (Rainnny)
 */
import { msg } from "gt-react";

/** Spread into the settings search index. */
export const THEME_GALLERY_SEARCH_ITEMS = [
  {
    id: "theme-gallery",
    title: msg("Theme gallery"),
    to: "/settings/appearance",
    searchTerms: [msg("Colors & themes"), msg("browse community themes install download t3themes")],
  },
] as const;
