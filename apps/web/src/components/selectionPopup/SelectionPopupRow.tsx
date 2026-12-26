/**
 * The Chat settings row that turns the text selection popup off.
 *
 * @author Braydon (Rainnny)
 */
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";

import { SettingResetButton, SettingsRow } from "../settings/settingsLayout";
import { useSearchableSetting } from "../settings/settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "../settings/useScopedSettings";
import { Switch } from "../ui/switch";

export function SelectionPopupRow() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...setting("selection-popup")}
      description={gt`Show actions such as Cite next to text you select in a reply or file. The Cite keyboard shortcut still works when this is off.`}
      resetAction={
        settings.selectionPopupEnabled !== DEFAULT_UNIFIED_SETTINGS.selectionPopupEnabled ? (
          <SettingResetButton
            ariaLabel={gt`Reset text selection popup to default`}
            onClick={() =>
              updateSettings({
                selectionPopupEnabled: DEFAULT_UNIFIED_SETTINGS.selectionPopupEnabled,
              })
            }
          />
        ) : null
      }
      control={
        <Switch
          checked={settings.selectionPopupEnabled}
          onCheckedChange={(checked) => updateSettings({ selectionPopupEnabled: Boolean(checked) })}
          aria-label={gt`Text selection popup`}
        />
      }
    />
  );
}
