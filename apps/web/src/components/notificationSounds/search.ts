/**
 * Settings search entries for the alert sound rows.
 *
 * @author Braydon (Rainnny)
 */
import { msg } from "gt-react";

/** Spread into the settings search index. */
export const ALERT_SOUND_SEARCH_ITEMS = [
  {
    id: "completion-sound",
    title: msg("Completion sound"),
    to: "/settings/general",
    searchTerms: [
      msg("Notifications"),
      msg("notification alert sound preset custom audio file mute finished"),
    ],
  },
  {
    id: "input-sound",
    title: msg("Input needed sound"),
    to: "/settings/general",
    searchTerms: [
      msg("Notifications"),
      msg("notification alert sound preset custom audio file mute approval"),
    ],
  },
] as const;
