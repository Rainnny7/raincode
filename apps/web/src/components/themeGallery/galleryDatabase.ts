/**
 * IndexedDB storage for the theme gallery: the cached catalog, and the wallpapers of installed
 * themes, which are too large for localStorage. IndexedDB also works over plain HTTP on a LAN,
 * where the Cache API does not.
 *
 * @author Braydon (Rainnny)
 */
const DATABASE_NAME = "t3code:theme-gallery";
const DATABASE_VERSION = 1;
const CATALOG_STORE = "catalog";
const BACKGROUND_STORE = "backgrounds";
const CATALOG_KEY = "current";

let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    const fail = (cause: unknown) => {
      database = undefined;
      reject(cause);
    };
    request.addEventListener("upgradeneeded", () => {
      request.result.createObjectStore(CATALOG_STORE);
      request.result.createObjectStore(BACKGROUND_STORE);
    });
    request.addEventListener("success", () => {
      const opened = request.result;
      const forget = () => {
        database = undefined;
      };
      opened.addEventListener("close", forget);
      opened.addEventListener("versionchange", () => {
        forget();
        opened.close();
      });
      resolve(opened);
    });
    request.addEventListener("error", () => fail(request.error));
    request.addEventListener("blocked", () => fail(new Error("The theme gallery is blocked.")));
  }));
}

async function withStore<A>(
  storeName: string,
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<A>,
): Promise<A> {
  const transaction = (await openDatabase()).transaction(storeName, mode);
  const request = use(transaction.objectStore(storeName));
  await new Promise<void>((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve());
    transaction.addEventListener("abort", () => reject(transaction.error));
    transaction.addEventListener("error", () => reject(transaction.error));
  });
  return request.result;
}

/** The cached catalog as stored; the caller validates it. */
export function readStoredCatalog(): Promise<unknown> {
  return withStore<unknown>(CATALOG_STORE, "readonly", (store) => store.get(CATALOG_KEY));
}

/** Replaces the cached catalog. */
export async function writeStoredCatalog(catalog: unknown): Promise<void> {
  await withStore(CATALOG_STORE, "readwrite", (store) => store.put(catalog, CATALOG_KEY));
}

/** The wallpaper saved for an installed theme, or null when it has none. */
export async function readStoredBackground(themeId: string): Promise<Blob | null> {
  const stored = await withStore<unknown>(BACKGROUND_STORE, "readonly", (store) =>
    store.get(themeId),
  );
  return stored instanceof Blob ? stored : null;
}

/** Saves an installed theme's wallpaper, or deletes it when `image` is null. */
export async function writeStoredBackground(themeId: string, image: Blob | null): Promise<void> {
  if (image === null) {
    await withStore(BACKGROUND_STORE, "readwrite", (store) => store.delete(themeId));
  } else {
    await withStore(BACKGROUND_STORE, "readwrite", (store) => store.put(image, themeId));
  }
}

/** Theme ids that have a saved wallpaper. */
export async function listStoredBackgrounds(): Promise<ReadonlyArray<string>> {
  const keys = await withStore(BACKGROUND_STORE, "readonly", (store) => store.getAllKeys());
  return keys.filter((key) => typeof key === "string");
}
