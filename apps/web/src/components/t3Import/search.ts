/**
 * The move from the official app's entry in Settings search.
 *
 * @author Braydon (Rainnny)
 */
import { msg } from "gt-react";

/** Spread into the settings search index. */
export const T3_IMPORT_SEARCH_ITEMS = [
  {
    id: "t3-import",
    title: msg("Move from the official app"),
    to: "/settings/general",
    primaryEnvironmentOnly: true,
    searchTerms: [msg("migrate import transfer copy existing install projects chats t3 code")],
  },
] as const;
