/**
 * Small wrappers around the GitHub CLI for the fork's workflows.
 *
 * @author Braydon (Rainnny)
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";

/** Runs the GitHub CLI against the fork and returns its trimmed output. */
export function gh(...args) {
  return NodeChildProcess.execFileSync("gh", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}

/** Keeps one open issue per title while there is a problem, and closes it when `problem` is null. */
export function reportProblem(title, problem) {
  const issues = JSON.parse(
    gh("issue", "list", "--state", "open", "--limit", "200", "--json", "number,title,body"),
  );
  const issue = issues.find((candidate) => candidate.title === title);
  if (problem === null) {
    if (issue) {
      gh("issue", "close", String(issue.number), "--comment", "Working again.");
    }
    return;
  }
  const body = `@${process.env.GITHUB_REPOSITORY_OWNER} ${problem}`;
  if (!issue) {
    gh("issue", "create", "--title", title, "--body", body);
  } else if (issue.body !== body) {
    gh("issue", "edit", String(issue.number), "--body", body);
  }
}

/** Writes values for later workflow steps and jobs. */
export function writeOutputs(outputs) {
  for (const [name, value] of Object.entries(outputs)) {
    const delimiter = `END_${crypto.randomUUID()}`;
    NodeFS.appendFileSync(
      process.env.GITHUB_OUTPUT,
      `${name}<<${delimiter}\n${value}\n${delimiter}\n`,
    );
  }
}
