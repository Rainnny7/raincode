/**
 * The `move:` link into the welcome page, which opens the move on its own instead of setup.
 *
 * @author Braydon (Rainnny)
 */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { ComponentType } from "react";

import {
  useEnvironmentCatalogReady,
  useEnvironmentIdentities,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { NoProjectsHero } from "../NoProjectsHero";
import { T3ImportPage } from "./T3ImportPage";

const decodeEnvironmentId = Schema.decodeOption(EnvironmentId);

/** Wraps the welcome route so every other link reaches it untouched. */
export function withT3ImportShortcut(Welcome: ComponentType) {
  return function T3ImportShortcut() {
    const hash = useLocation({ select: (location) => location.hash });
    return hash.startsWith("move:") ? <MoveShortcut hash={hash} /> : <Welcome />;
  };
}

function MoveShortcut({ hash }: { readonly hash: string }) {
  const navigate = useNavigate();
  const requestedId = Option.getOrUndefined(decodeEnvironmentId(hash.slice(hash.indexOf(":") + 1)));
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environments = useEnvironmentIdentities();
  const isReady = useEnvironmentCatalogReady();
  // The root can remount this pending outlet after navigation; do not reopen the move.
  const isWelcomeRoute = useLocation({ select: ({ pathname }) => /^\/welcome\/?$/.test(pathname) });
  if (!isReady && (requestedId !== undefined || primaryEnvironmentId === null)) return null;
  // Never switch to a different computer than the one the link was opened for.
  const known = environments.some((environment) => environment.environmentId === requestedId);
  if (requestedId === undefined || !known || !isWelcomeRoute) return <NoProjectsHero />;
  return (
    <T3ImportPage
      key={requestedId}
      environmentId={requestedId}
      firstStart={false}
      onClose={() => void navigate({ to: "/settings/general", replace: true })}
    />
  );
}
