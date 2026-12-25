/**
 * The theme gallery: its dialog, the preview bar that replaces it while a theme is tried on, and
 * the warning before an edited theme is overwritten.
 *
 * @author Braydon (Rainnny)
 */
import { T } from "gt-react";
import { useEffect, useState } from "react";

import { DialogWindow } from "../DialogWindow";
import { Dialog, DialogDescription, DialogHeader, DialogPopup, DialogTitle } from "../ui/dialog";
import { GalleryBrowser, INITIAL_GALLERY_FILTER } from "./GalleryBrowser";
import { GalleryPreviewBar } from "./GalleryPreviewBar";
import { loadGalleryCatalog } from "./galleryCatalog";
import { pruneGalleryInstalls } from "./galleryInstalls";
import { endGalleryPreview } from "./galleryPreview";
import { GALLERY_SITE_URL } from "./gallerySource";
import { useGalleryStore } from "./galleryStore";

/** Mounted from the first opening on; draws nothing while the gallery is closed. */
export function ThemeGallery() {
  const isOpen = useGalleryStore((store) => store.isOpen);
  const preview = useGalleryStore((store) => store.preview);
  // Held here because the dialog's content unmounts during a preview.
  const [filter, setFilter] = useState(INITIAL_GALLERY_FILTER);

  const close = () => {
    useGalleryStore.setState({ isOpen: false });
    setFilter(INITIAL_GALLERY_FILTER);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- downloads the gallery while it is open and stops when it closes
  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    void loadGalleryCatalog(controller.signal);
    void pruneGalleryInstalls().catch(() => undefined);
    return () => controller.abort();
  }, [isOpen]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- puts the saved theme back on the document if the app tree unmounts, such as for the error page
  useEffect(() => endGalleryPreview, []);

  const isDialogOpen = isOpen && preview === null;
  return (
    <>
      <DialogWindow open={isDialogOpen} onWindowClosed={close}>
        <Dialog
          open={isDialogOpen}
          onOpenChange={(open) => {
            if (!open) close();
          }}
        >
          <DialogPopup className="h-[56rem] max-h-[calc(100dvh-3rem)] max-w-6xl">
            <DialogHeader>
              <DialogTitle>
                <T>Theme gallery</T>
              </DialogTitle>
              <DialogDescription>
                <T>
                  Themes made by the community, from{" "}
                  <a
                    className="underline underline-offset-4 hover:text-foreground"
                    href={GALLERY_SITE_URL}
                    rel="noreferrer"
                    target="_blank"
                  >
                    t3themes.com
                  </a>
                  . Preview one to try it on the whole app before you keep it.
                </T>
              </DialogDescription>
            </DialogHeader>
            <GalleryBrowser filter={filter} onFilterChange={setFilter} />
          </DialogPopup>
        </Dialog>
      </DialogWindow>
      {preview ? <GalleryPreviewBar preview={preview} /> : null}
    </>
  );
}
