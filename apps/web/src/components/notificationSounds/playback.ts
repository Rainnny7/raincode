/**
 * Turns an alert's saved choice into audio, for real alerts and for previews in Settings. Anything
 * that fails to load plays the default sound instead, so an alert is never silently lost.
 *
 * @author Braydon (Rainnny)
 */
import { readCustomSound } from "./customSound";
import { readAlertSoundSelection, subscribeAlertSoundSelections } from "./selection";
import { ALERT_SOUND_PRESETS, type AlertKind } from "./sounds";

type LoadUrl = (context: AudioContext, url: string) => Promise<AudioBuffer>;

const customBuffers = new Map<AlertKind, { id: string; buffer: Promise<AudioBuffer> }>();

function loadCustomBuffer(context: AudioContext, kind: AlertKind, id: string) {
  let entry = customBuffers.get(kind);
  if (entry?.id !== id) {
    const buffer = readCustomSound(kind).then((data) => {
      if (!data) throw new Error("The custom alert sound is missing.");
      return context.decodeAudioData(data);
    });
    entry = { id, buffer };
    customBuffers.set(kind, entry);
    buffer.catch(() => {
      if (customBuffers.get(kind)?.buffer === buffer) customBuffers.delete(kind);
    });
  }
  return entry.buffer;
}

async function loadSelected(
  context: AudioContext,
  kind: AlertKind,
  defaultUrl: string,
  loadUrl: LoadUrl,
): Promise<{ buffer: AudioBuffer; fellBack: boolean } | null> {
  const { sound, custom } = readAlertSoundSelection(kind);
  if (sound === "none") return null;
  if (sound !== "default") {
    try {
      if (sound !== "custom") {
        return { buffer: await loadUrl(context, ALERT_SOUND_PRESETS[sound].url), fellBack: false };
      }
      if (custom) {
        return { buffer: await loadCustomBuffer(context, kind, custom.id), fellBack: false };
      }
    } catch {
      // Fall through to the default sound.
    }
  }
  return { buffer: await loadUrl(context, defaultUrl), fellBack: sound !== "default" };
}

/** The decoded sound an alert should play now, or null when its sound is None. */
export async function loadAlertBuffer(
  context: AudioContext,
  kind: AlertKind,
  defaultUrl: string,
  loadUrl: LoadUrl,
): Promise<AudioBuffer | null> {
  return (await loadSelected(context, kind, defaultUrl, loadUrl))?.buffer ?? null;
}

/** Decodes both alerts ahead of time, and again whenever a choice changes. Call once. */
export function preloadAlertSounds(
  context: AudioContext,
  defaultUrls: Record<AlertKind, string>,
  loadUrl: LoadUrl,
) {
  const preload = (kind: AlertKind) => {
    void loadAlertBuffer(context, kind, defaultUrls[kind], loadUrl).catch(() => undefined);
  };
  preload("completion");
  preload("input");
  subscribeAlertSoundSelections(preload);
}

let previewContext: AudioContext | undefined;
let previewSource: AudioBufferSourceNode | undefined;
let previewRequest = 0;

/** Stops the playing preview and cancels one that is still loading. */
export function stopAlertSoundPreview() {
  previewRequest += 1;
  previewSource?.stop();
  previewSource = undefined;
}

/**
 * Plays an alert's chosen sound from a click, replacing any earlier preview. Uses its own audio
 * context so it works before alerts have unlocked theirs.
 */
export async function previewAlertSound(
  kind: AlertKind,
  defaultUrl: string,
): Promise<"played" | "fallback" | "failed"> {
  stopAlertSoundPreview();
  const request = previewRequest;
  if (typeof AudioContext === "undefined") return "failed";
  const context = (previewContext ??= new AudioContext());
  // Resume before the first await, while the click still counts as a gesture.
  void context.resume().catch(() => undefined);
  try {
    const selected = await loadSelected(context, kind, defaultUrl, async (target, url) => {
      const response = await fetch(url);
      return target.decodeAudioData(await response.arrayBuffer());
    });
    if (!selected || request !== previewRequest) return "played";
    previewSource = context.createBufferSource();
    previewSource.buffer = selected.buffer;
    previewSource.connect(context.destination);
    previewSource.start();
    return selected.fellBack ? "fallback" : "played";
  } catch {
    return "failed";
  }
}
