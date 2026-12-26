/**
 * Client state for moving over from an official T3 Code install.
 *
 * @author Braydon (Rainnny)
 */
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Atom from "effect/reactivity/Atom";

import type * as EnvironmentRegistry from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

/** Spread into the server environment atoms. */
export function createT3ImportAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry.EnvironmentRegistry | R, E>,
) {
  return {
    t3ImportInstall: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:server:t3-import-install",
      tag: WS_METHODS.t3ImportInspect,
      idleTtlMs: 0,
    }),
    t3ImportStatus: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:server:t3-import-status",
      tag: WS_METHODS.t3ImportStatus,
      idleTtlMs: 0,
    }),
    startT3Import: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:server:start-t3-import",
      tag: WS_METHODS.t3ImportStart,
      concurrency: { mode: "singleFlight", key: ({ environmentId }) => environmentId },
    }),
  };
}
