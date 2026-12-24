/**
 * What the move screen offers, and what the user's choices add up to.
 *
 * @author Braydon (Rainnny)
 */
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  T3ImportChatRange,
  T3ImportInstall,
  T3ImportSelection,
} from "@t3tools/contracts/t3Import";

export interface T3ImportChoices {
  readonly settings: boolean;
  readonly savedKeys: boolean;
  readonly projectIds: ReadonlySet<ProjectId>;
  readonly chats: boolean;
  readonly range: T3ImportChatRange;
  readonly scheduledTasks: boolean;
}

export const movableProjects = (install: T3ImportInstall) =>
  install.projects.filter((project) => project.folderExists);

/** Everything, except scheduled tasks: two apps with the same task would both run it. */
export const defaultChoices = (install: T3ImportInstall): T3ImportChoices => ({
  settings: true,
  savedKeys: true,
  projectIds: new Set(movableProjects(install).map((project) => project.projectId)),
  chats: true,
  range: "all",
  scheduledTasks: false,
});

export const countChats = (install: T3ImportInstall, choices: T3ImportChoices) =>
  install.projects.reduce(
    (total, project) =>
      choices.projectIds.has(project.projectId) ? total + project.newChats[choices.range] : total,
    0,
  );

/** What to ask the server for, or null while nothing is chosen. */
export function toSelection(
  install: T3ImportInstall,
  choices: T3ImportChoices,
): T3ImportSelection | null {
  const chatsMove = install.chatsUnavailable === null;
  const selection: T3ImportSelection = {
    settings: choices.settings,
    savedKeys: choices.settings && choices.savedKeys,
    projectIds: [...choices.projectIds],
    chats: chatsMove && choices.chats && countChats(install, choices) > 0 ? choices.range : null,
    scheduledTasks: chatsMove && choices.scheduledTasks && install.scheduledTasks > 0,
  };
  return selection.settings || selection.projectIds.length > 0 || selection.scheduledTasks
    ? selection
    : null;
}
