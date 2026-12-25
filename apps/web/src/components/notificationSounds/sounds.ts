/**
 * The alert sounds a person can pick: today's default, bundled presets, none, or their own file.
 *
 * @author Braydon (Rainnny)
 */
import { msg, type Msg } from "gt-react";
import * as Schema from "effect/Schema";

import bubbleUrl from "./assets/bubble.mp3";
import chimeUrl from "./assets/chime.mp3";
import glassUrl from "./assets/glass.mp3";
import harpUrl from "./assets/harp.mp3";
import knockUrl from "./assets/knock.mp3";
import marimbaUrl from "./assets/marimba.mp3";

/** The two alerts that each have their own sound. */
export type AlertKind = "completion" | "input";

/** Bundled sounds, in menu order. */
export const ALERT_SOUND_PRESETS = {
  chime: { url: chimeUrl, label: msg({ context: "name of an alert sound" })`Chime` },
  marimba: { url: marimbaUrl, label: msg({ context: "name of an alert sound" })`Marimba` },
  bubble: { url: bubbleUrl, label: msg({ context: "name of an alert sound" })`Bubble` },
  glass: { url: glassUrl, label: msg({ context: "name of an alert sound" })`Glass` },
  harp: { url: harpUrl, label: msg({ context: "name of an alert sound" })`Harp` },
  knock: { url: knockUrl, label: msg({ context: "name of an alert sound" })`Knock` },
} satisfies Record<string, { url: string; label: string | Msg }>;

const PresetId = Schema.Literals(["chime", "marimba", "bubble", "glass", "harp", "knock"]);

/** One alert's saved choice. The file's details stay while another sound is selected. */
export const AlertSoundSelection = Schema.Struct({
  sound: Schema.Union([PresetId, Schema.Literals(["default", "none", "custom"])]),
  custom: Schema.optionalKey(Schema.Struct({ id: Schema.String, name: Schema.String })),
});
export type AlertSoundSelection = typeof AlertSoundSelection.Type;

export const DEFAULT_ALERT_SOUND_SELECTION: AlertSoundSelection = { sound: "default" };
