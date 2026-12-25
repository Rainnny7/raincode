/**
 * A person's own alert audio, stored in IndexedDB on this device only.
 *
 * @author Braydon (Rainnny)
 */
import type { AlertKind } from "./sounds";

export const MAX_CUSTOM_SOUND_MEGABYTES = 2;
export const MAX_CUSTOM_SOUND_SECONDS = 10;

const DATABASE_NAME = "raincode:notification-sounds";
const STORE_NAME = "files";

/** Why a chosen file was not saved. */
export type CustomSoundProblem = "too-large" | "too-long" | "unreadable" | "storage";

function withStore<Result>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<Result>,
): Promise<Result> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DATABASE_NAME, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(STORE_NAME);
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const transaction = database.transaction(STORE_NAME, mode);
      const request = run(transaction.objectStore(STORE_NAME));
      transaction.oncomplete = () => {
        database.close();
        resolve(request.result);
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error);
      };
    };
  });
}

/** The stored audio for an alert, if this device still has it. */
export function readCustomSound(kind: AlertKind): Promise<ArrayBuffer | undefined> {
  return withStore<ArrayBuffer | undefined>("readonly", (store) => store.get(kind));
}

export async function removeCustomSound(kind: AlertKind): Promise<void> {
  await withStore("readwrite", (store) => store.delete(kind));
}

/** Checks that a file decodes and is short and small enough, then replaces the alert's audio. */
export async function saveCustomSound(
  kind: AlertKind,
  file: File,
): Promise<CustomSoundProblem | null> {
  if (file.size > MAX_CUSTOM_SOUND_MEGABYTES * 1024 * 1024) return "too-large";
  let data: ArrayBuffer;
  let seconds: number;
  try {
    data = await file.arrayBuffer();
    // Offline contexts decode without a gesture. Decoding detaches its input, hence the copy.
    seconds = (await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(data.slice(0))).duration;
  } catch {
    return "unreadable";
  }
  if (seconds > MAX_CUSTOM_SOUND_SECONDS) return "too-long";
  try {
    await withStore("readwrite", (store) => store.put(data, kind));
  } catch {
    return "storage";
  }
  return null;
}
