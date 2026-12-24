/**
 * The way back into the move from Settings, for anyone who skipped it or has newer chats to bring.
 *
 * @author Braydon (Rainnny)
 */
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";

import { useEnvironment, usePrimaryEnvironmentId } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { SettingsRow, SettingsSection } from "../settings/settingsLayout";
import { useSearchableSetting } from "../settings/settingsSearch";
import { Button } from "../ui/button";
import { OFFICIAL_APP_NAME } from "./officialApp";

export function T3ImportSettingsSection() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const environmentId = usePrimaryEnvironmentId();
  const supported =
    useEnvironment(environmentId)?.serverConfig?.environment.capabilities.t3Import === true;
  const allowed = useAtomValue(serverEnvironment.startT3Import.permissionAtom(environmentId));
  if (environmentId === null || !supported || !allowed) return null;
  return (
    <SettingsSection id="t3-import" title={gt`Move from ${{ app: OFFICIAL_APP_NAME }}`} hideTitle>
      <SettingsRow
        id={setting("t3-import").id}
        title={gt`Move from ${{ app: OFFICIAL_APP_NAME }}`}
        description={gt`Bring over your settings, projects and chats from the ${{ app: OFFICIAL_APP_NAME }} on this computer. Run it again any time to pick up newer chats.`}
        control={
          <Button
            size="sm"
            variant="outline"
            render={<Link to="/welcome" hash={`move:${environmentId}`} />}
          >
            <T context="verb, opens a page">Open</T>
          </Button>
        }
      />
    </SettingsSection>
  );
}
