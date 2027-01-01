/**
 * The text selection popup's entry in Settings search.
 *
 * @author Braydon (Rainnny)
 */
import { msg } from "gt-react";

/** Spread into the settings search index. */
export const SELECTION_POPUP_SEARCH_ITEMS = [
  {
    id: "selection-popup",
    title: msg("Text selection popup"),
    to: "/settings/chat",
    searchTerms: [
      msg("Activity"),
      msg("highlight select floating toolbar cite quote side chat read aloud"),
    ],
  },
] as const;
