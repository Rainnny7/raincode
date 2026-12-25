/**
 * The warning before the gallery's version overwrites a theme the user has edited.
 *
 * @author Braydon (Rainnny)
 */
import { T, Var } from "gt-react";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";

/** Open while `name` is set. */
export function ReplaceEditedThemeDialog({
  name,
  onCancel,
  onReplace,
}: {
  name: string | null;
  onCancel: () => void;
  onReplace: () => void;
}) {
  return (
    <AlertDialog
      open={name !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>
            <T>
              Replace your edited “<Var>{name}</Var>”?
            </T>
          </AlertDialogTitle>
          <AlertDialogDescription>
            <T>
              You changed this theme after installing it. The gallery's version will overwrite your
              changes. To keep them, duplicate the theme in Settings first.
            </T>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </AlertDialogClose>
          <Button onClick={onReplace}>
            <T>Replace theme</T>
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
