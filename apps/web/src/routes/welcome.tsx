import {
  createFileRoute,
  redirect,
  useCanGoBack,
  useLocation,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { useState } from "react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";

import { NoProjectsHero } from "../components/NoProjectsHero";
import { DesktopSignInStep } from "../components/onboarding/DesktopSignInStep";
import { WelcomePage } from "../components/onboarding/WelcomePage";
import { T3ImportPage } from "../components/t3Import/T3ImportPage";
import { T3ImportStep } from "../components/t3Import/T3ImportStep";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import {
  useEnvironmentCatalogReady,
  useEnvironmentIdentities,
  usePrimaryEnvironmentId,
} from "../state/environments";

const decodeEnvironmentId = Schema.decodeOption(EnvironmentId);
const decodeProviderInstanceId = Schema.decodeUnknownOption(ProviderInstanceId);

export const Route = createFileRoute("/welcome")({
  beforeLoad: ({ context }) => {
    const { authGateState } = context;
    if (authGateState.status !== "authenticated" && authGateState.status !== "hosted-static") {
      throw redirect({ to: "/pair", replace: true });
    }
  },
  // `setup` names an agent to start setting up, as a chat banner's Set up button asks.
  validateSearch: (raw: Record<string, unknown>): { setup?: ProviderInstanceId | undefined } => ({
    setup: Option.getOrUndefined(decodeProviderInstanceId(raw.setup)),
  }),
  component: WelcomeRouteView,
});

function WelcomeRouteView() {
  const navigate = useNavigate();
  const router = useRouter();
  // False after a browser sign-in returns here: the entry before it is the sign-in site.
  const canGoBack = useCanGoBack();
  const hash = useLocation({ select: (location) => location.hash });
  const { setup: setupInstanceId } = Route.useSearch();
  const reviewProjects = hash.startsWith("projects:");
  const resumeAgents = hash.startsWith("agents:");
  const moveOver = hash.startsWith("move:");
  // Sign-in, project import and move shortcuts carry the computer they were opened for.
  const resumeEnvironmentId =
    resumeAgents || reviewProjects || moveOver
      ? Option.getOrUndefined(decodeEnvironmentId(hash.slice(hash.indexOf(":") + 1)))
      : undefined;
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environments = useEnvironmentIdentities();
  const isReady = useEnvironmentCatalogReady();
  // Trust the id only once the catalog has it.
  const waitingForCatalog =
    !isReady && (resumeEnvironmentId !== undefined || primaryEnvironmentId === null);
  const resumeKnown =
    resumeEnvironmentId !== undefined &&
    environments.some((environment) => environment.environmentId === resumeEnvironmentId);
  // An import shortcut must never silently switch to a different computer.
  const environmentId =
    (resumeKnown ? resumeEnvironmentId : undefined) ??
    (reviewProjects || moveOver ? null : primaryEnvironmentId);
  // A Set up asked for one computer never starts on another.
  const setupForEnvironment = resumeAgents && !resumeKnown ? undefined : setupInstanceId;
  // The root can remount this pending outlet after navigation; do not reopen setup.
  const isWelcomeRoute = useLocation({ select: ({ pathname }) => /^\/welcome\/?$/.test(pathname) });
  const [dismissed, setDismissed] = useState(false);
  const openNewThread = useNewThreadHandler();
  if (waitingForCatalog) return null;
  if (environmentId === null || !isWelcomeRoute || dismissed) return <NoProjectsHero />;
  if (moveOver) {
    return (
      <T3ImportPage
        key={environmentId}
        environmentId={environmentId}
        firstStart={false}
        onClose={() => void navigate({ to: "/settings/general", replace: true })}
      />
    );
  }
  // Plain first-run setup only: a shortcut into one part of setup goes straight there.
  const firstRun = !reviewProjects && !resumeAgents && setupInstanceId === undefined;
  return (
    <T3ImportStep key={environmentId} enabled={firstRun} environmentId={environmentId}>
      <DesktopSignInStep enabled={firstRun}>
        <WelcomePage
          key={environmentId}
          environmentId={environmentId}
          reviewProjects={reviewProjects}
          setupInstanceId={setupForEnvironment}
          onCancel={
            reviewProjects
              ? () => void navigate({ to: "/settings/projects", replace: true })
              : resumeAgents && canGoBack
                ? () => router.history.back()
                : undefined
          }
          onDone={async (projectRef) => {
            setDismissed(true);
            if (projectRef !== undefined) {
              await openNewThread(projectRef, { replace: true }).catch(() =>
                navigate({ to: "/", replace: true }),
              );
              return;
            }
            await navigate({ to: "/", replace: true });
          }}
        />
      </DesktopSignInStep>
    </T3ImportStep>
  );
}
