/**
 * The floating bar shown while a gallery theme is tried on the whole app.
 *
 * @author Braydon (Rainnny)
 */
import { T, useGT, Var } from "gt-react";
import { MoonIcon, SunIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { isGalleryThemeEdited } from "./galleryInstalls";
import { revertGalleryPreview, setGalleryPreviewAppearance } from "./galleryPreview";
import type { GalleryPreview } from "./galleryStore";
import { ReplaceEditedThemeDialog } from "./ReplaceEditedThemeDialog";
import { useGalleryActions } from "./useGalleryActions";

/** Keep saves and switches to the theme; Revert puts the old one back and returns to the gallery. */
export function GalleryPreviewBar({ preview }: { preview: GalleryPreview }) {
  const gt = useGT();
  const { keep } = useGalleryActions();
  const [isKeeping, setIsKeeping] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const { download, appearance, modes, background } = preview;
  const { label } = download.theme;

  const save = async () => {
    setIsConfirming(false);
    setIsKeeping(true);
    await keep(download);
    setIsKeeping(false);
  };

  return (
    <>
      <section
        aria-label={gt`Theme preview`}
        className="dialog-glass fixed inset-x-2 top-[calc(var(--workspace-topbar-height)+0.5rem)] z-[110] mx-auto flex w-fit max-w-[calc(100%-1rem)] flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2 text-popover-foreground [-webkit-app-region:no-drag]"
      >
        <div className="min-w-0 text-sm" role="status">
          <p className="max-w-64 truncate">
            <T>
              Previewing <Var>{label}</Var>
            </T>
          </p>
          {background === "loading" ? (
            <p className="text-muted-foreground text-xs">
              <T>Loading background image...</T>
            </p>
          ) : background === "failed" ? (
            <p className="text-muted-foreground text-xs">
              <T>Background image unavailable</T>
            </p>
          ) : null}
        </div>
        {modes.length > 1 ? (
          <ToggleGroup
            aria-label={gt`Preview appearance`}
            value={[appearance]}
            onValueChange={([value]) => {
              if (value === "light" || value === "dark") setGalleryPreviewAppearance(value);
            }}
          >
            <ToggleGroupItem aria-label={gt`Light mode`} value="light">
              <SunIcon />
            </ToggleGroupItem>
            <ToggleGroupItem aria-label={gt`Dark mode`} value="dark">
              <MoonIcon />
            </ToggleGroupItem>
          </ToggleGroup>
        ) : null}
        <div className="flex items-center gap-2">
          <Button autoFocus size="sm" variant="outline" onClick={revertGalleryPreview}>
            <T context="button, puts the previous theme back">Revert</T>
          </Button>
          <Button
            disabled={isKeeping}
            size="sm"
            onClick={() => {
              if (isGalleryThemeEdited(download.entry)) setIsConfirming(true);
              else void save();
            }}
          >
            {isKeeping ? <Spinner /> : null}
            <T context="button, keeps the theme being previewed">Keep</T>
          </Button>
        </div>
      </section>
      <ReplaceEditedThemeDialog
        name={isConfirming ? label : null}
        onCancel={() => setIsConfirming(false)}
        onReplace={() => void save()}
      />
    </>
  );
}
