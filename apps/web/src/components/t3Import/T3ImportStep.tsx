/**
 * The first step of a fresh start, shown only when an official T3 Code install is on this computer.
 * In every other case, and once moved or skipped, it renders `children`, the rest of setup.
 *
 * @author Braydon (Rainnny)
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { type ReactNode, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useEnvironment } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { T3ImportPage } from "./T3ImportPage";

const FINISHED_STORAGE_KEY = "raincode:t3-import-step-finished:v1";

export function T3ImportStep({
  enabled,
  environmentId,
  children,
}: {
  // False for routes that ask for a specific part of setup.
  readonly enabled: boolean;
  readonly environmentId: EnvironmentId;
  readonly children: ReactNode;
}) {
  const supportedNow =
    useEnvironment(environmentId)?.serverConfig?.environment.capabilities.t3Import === true;
  // The move restarts the server, and the step has to outlast that gap.
  const [supported, setSupported] = useState(supportedNow);
  if (supportedNow && !supported) setSupported(true);
  const [finished, setFinished] = useLocalStorage(FINISHED_STORAGE_KEY, false, Schema.Boolean);
  // Works even when storage refuses the write; storing it only spares the next launch.
  const [finishedNow, setFinishedNow] = useState(false);
  if (!enabled || !supported || finished || finishedNow) return children;
  return (
    <InstallGate
      environmentId={environmentId}
      onClose={() => {
        setFinishedNow(true);
        setFinished(true);
      }}
    >
      {children}
    </InstallGate>
  );
}

function InstallGate({
  environmentId,
  onClose,
  children,
}: {
  readonly environmentId: EnvironmentId;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const install = useEnvironmentQuery(
    serverEnvironment.t3ImportInstall({ environmentId, input: {} }),
  );
  const status = useEnvironmentQuery(
    serverEnvironment.t3ImportStatus({ environmentId, input: {} }),
  );
  const onboardingDone = useClientSettings((settings) => settings.onboardingCompletedAt) !== null;
  // Projects arriving end the first start by themselves, so a move under way counts for more.
  const [opened, setOpened] = useState(false);
  const underWay = status.data !== null && status.data._tag !== "Idle";
  const offered = install.data !== null && status.data !== null && !onboardingDone;
  if (!opened && (underWay || offered)) setOpened(true);
  if (opened) return <T3ImportPage environmentId={environmentId} firstStart onClose={onClose} />;
  const looking = install.error === null && status.error === null && !onboardingDone;
  if (looking && !(install.isSuccess && status.isSuccess)) return null;
  return children;
}
