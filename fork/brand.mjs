/**
 * Turns an official checkout into Rain Code during a build (`source <owner/repo>` before it,
 * `bundle` after). Replacements that stop matching fail, so T3 branding never ships by accident.
 * @author Braydon (Rainnny)
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const OFFICIAL_NAME = "T3 Code";
const FORK_NAME = "Rain Code";
const APP_ID = "com.rainnny.raincode";
const LINUX_APP_ID = "com.rainnny.RainCode";
const ROOT = NodePath.resolve(import.meta.dirname, "..");

// Old official profile folders keep their real names, because the app looks them up on disk.
const DISPLAY_NAME = /T3 Code(?! \((?:Alpha|Dev)\))/g;

const resolve = (path) => NodePath.join(ROOT, path);

/** Applies exact replacements to one file and fails when any of them no longer matches. */
function replaceInFile(path, replacements) {
  let text = NodeFS.readFileSync(resolve(path), "utf8");
  for (const [search, replacement] of replacements) {
    if (!text.includes(search)) {
      throw new Error(
        `${path} no longer contains ${JSON.stringify(search)}. Update fork/brand.mjs.`,
      );
    }
    text = text.replaceAll(search, () => replacement);
  }
  NodeFS.writeFileSync(resolve(path), text);
}

// The official data folder as a path segment, so neither "app.t3.codes" nor "...t3" matches.
const OFFICIAL_HOME = /(?<=[/"'`~ ])\.t3(?=[/"'`})])/g;
// The worktree check in this file has to keep recognising the official app's worktrees.
const KEEPS_OFFICIAL_HOME = "AgentSessionScanner.ts";

/** Moves all app data to its own folder, here and on machines reached over SSH or WSL. */
function separateHome() {
  for (const directory of ["apps/desktop/src", "apps/server/src", "packages/ssh/src"]) {
    let count = 0;
    for (const entry of NodeFS.readdirSync(resolve(directory), {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!entry.isFile() || !/(?<!\.test)\.(?:ts|cjs|mjs)$/.test(entry.name)) continue;
      if (entry.name === KEEPS_OFFICIAL_HOME) continue;
      const path = NodePath.join(entry.parentPath, entry.name);
      const text = NodeFS.readFileSync(path, "utf8");
      const separated = text.replace(OFFICIAL_HOME, () => {
        count += 1;
        return ".raincode";
      });
      if (separated !== text) NodeFS.writeFileSync(path, separated);
    }
    if (count === 0) throw new Error(`No official data folder found in ${directory}.`);
  }
}

/** Shares nothing with an installed official app, so both can be open at the same time. */
function separateFromOfficialApp() {
  separateHome();
  // The browser profile also holds the lock that allows one running copy. Without older profiles
  // to look for, nothing is imported from the official app.
  replaceInFile("apps/desktop/src/app/DesktopUserData.ts", [
    [
      '{ current: "t3code-v2", legacy: "T3 Code (Alpha)" }',
      '{ current: "raincode", legacy: "raincode" }',
    ],
    ['"t3code", "Local State"', '"raincode", "Local State"'],
  ]);
  replaceInFile("apps/desktop/src/app/DesktopLegacyLocalStorage.ts", [
    [
      'const V1_PROFILE_NAMES = ["T3 Code (Alpha)", "t3code"];',
      "const V1_PROFILE_NAMES: string[] = [];",
    ],
  ]);
  // A new install would put its own `t3` command on PATH. Settings can still install it.
  replaceInFile("apps/desktop/src/app/DesktopApp.ts", [
    [
      "const installCli = (yield* DesktopCliCommand.DesktopCliCommand).installOnFirstLaunch;",
      "const installCli = Effect.void;",
    ],
  ]);
  replaceInFile("apps/desktop/src/app/DesktopEarlyElectronStartup.ts", [
    ['"com.t3tools.T3Code.desktop"', `"${LINUX_APP_ID}.desktop"`],
  ]);
  replaceInFile("scripts/build-desktop-artifact.ts", [
    ['StartupWMClass: "com.t3tools.T3Code"', `StartupWMClass: "${LINUX_APP_ID}"`],
  ]);
  // The background service: systemd on Linux, a scheduled task on Windows.
  replaceInFile("apps/server/src/cloud/bootService.ts", [
    ['const BOOT_SERVICE_NAME = "t3code"', 'const BOOT_SERVICE_NAME = "raincode"'],
    ['"com.t3tools.t3code.service"', `"${APP_ID}.service"`],
    ['localAppData, "t3code"', 'localAppData, "raincode"'],
    ["status t3code.service", "status raincode.service"],
  ]);
  replaceInFile("apps/server/src/serviceLauncher.ts", [
    ['localAppData, "t3code"', 'localAppData, "raincode"'],
    ["`t3code-${domain}-${userName}`", "`raincode-${domain}-${userName}`"],
  ]);
  replaceInFile("apps/server/src/cli/update.ts", [['"/t3code.service"', '"/raincode.service"']]);
}

function brandIcons() {
  for (const [channel, directory, prefix, webPrefix] of [
    ["stable", "assets/prod", "black", "t3-black"],
    ["nightly", "assets/nightly", "nightly", "nightly"],
  ]) {
    const targets = {
      "icon-1024.png": [
        `${prefix}-ios-1024.png`,
        `${prefix}-macos-1024.png`,
        `${prefix}-universal-1024.png`,
      ],
      "icon-512.png": [`${webPrefix}-web-icon-512x512.png`],
      "icon-192.png": [`${webPrefix}-web-icon-192x192.png`],
      "icon-180.png": [`${webPrefix}-web-apple-touch-180.png`],
      "icon-32.png": [`${webPrefix}-web-favicon-32x32.png`],
      "icon-16.png": [`${webPrefix}-web-favicon-16x16.png`],
      "icon.ico": [`${webPrefix}-web-favicon.ico`, `${webPrefix}-windows.ico`],
    };
    for (const [source, names] of Object.entries(targets)) {
      for (const name of names) {
        const target = resolve(`${directory}/${name}`);
        if (!NodeFS.existsSync(target)) {
          throw new Error(`${directory}/${name} no longer exists. Update fork/brand.mjs.`);
        }
        NodeFS.copyFileSync(resolve(`fork/brand/${channel}/${source}`), target);
      }
    }
  }
}

function brandSource(repository) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? "")) {
    throw new Error("Pass the fork's repository as owner/name.");
  }
  brandIcons();
  separateFromOfficialApp();

  // A separate app id, package name and file name let this install beside the official app.
  replaceInFile("scripts/build-desktop-artifact.ts", [
    ['const DESKTOP_APP_ID = "com.t3tools.t3code"', `const DESKTOP_APP_ID = "${APP_ID}"`],
    [
      '    name: "t3code",\n    version: appVersion,',
      '    name: "raincode",\n    version: appVersion,',
    ],
    ['"T3-Code-', '"Rain-Code-'],
    ['homepage: "https://t3.codes"', `homepage: "https://github.com/${repository}"`],
    ['author: "T3 Tools"', 'author: "Rainnny"'],
    [
      "T3 Code is an open-source desktop app for coding agents.",
      "Rain Code is an unofficial fork of T3 Code, not affiliated with T3 Tools.",
    ],
    ['"T3 Code (Nightly)"', '"Rain Code (Nightly)"'],
    ['?? "T3 Code")', '?? "Rain Code")'],
    // The .deb would install files that belong to the official package.
    ['target: target === "AppImage" ? [target, "deb"] : [target],', "target: [target],"],
  ]);
  replaceInFile("apps/desktop/package.json", [
    ['"productName": "T3 Code', '"productName": "Rain Code'],
  ]);
  replaceInFile("apps/desktop/resources/installer.nsh", [[OFFICIAL_NAME, FORK_NAME]]);
  replaceInFile("apps/desktop/src/app/DesktopEnvironment.ts", [
    ['"com.t3tools.t3code"', `"${APP_ID}"`],
  ]);

  // Updates and the servers it installs on other machines must come from the fork's own releases.
  replaceInFile("packages/shared/src/cliRelease.ts", [
    [
      'const CLI_RELEASE_REPOSITORY = "pingdotgg/t3code"',
      `const CLI_RELEASE_REPOSITORY = "${repository}"`,
    ],
  ]);
  replaceInFile("apps/desktop/src/app/DesktopStartupRecovery.ts", [
    ["https://github.com/pingdotgg/t3code/releases", `https://github.com/${repository}/releases`],
  ]);
  // Switching tracks asks npm for the newest official version, which the fork may not have built
  // yet. The release workflow publishes the same answer for the fork's own versions.
  replaceInFile("apps/server/src/cloud/npmRelease.ts", [
    [
      "https://registry.npmjs.org/t3/${spec}",
      `https://github.com/${repository}/releases/download/\${/^\\d/.test(spec) ? "v" + spec : "update-feed"}/t3-\${spec}.json`,
    ],
    ['const npmPath = yield* resolveCommandPath("npm");', "const npmPath = null as string | null;"],
  ]);

  NodeFS.copyFileSync(
    resolve("fork/brand/Wordmark.tsx.template"),
    resolve("apps/web/src/components/T3Wordmark.tsx"),
  );
  replaceInFile("apps/web/src/components/sidebar/SidebarChrome.tsx", [
    ['aria-label="T3"', "aria-hidden"],
    ['{"Code"}', `{"${FORK_NAME}"}`],
  ]);
  replaceInFile("apps/web/src/components/ui/standalone-page.tsx", [
    [">Code</span>", `>${FORK_NAME}</span>`],
  ]);
}

/**
 * Renames the app in built text. Translations are looked up by a hash of the original wording, so
 * renaming the source would lose them, while the built files already carry the finished hashes.
 */
function brandBundle() {
  for (const directory of ["apps/server/dist/client", "apps/desktop/dist-electron"]) {
    let count = 0;
    for (const entry of NodeFS.readdirSync(resolve(directory), {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!entry.isFile() || !/\.(?:js|mjs|cjs|html|webmanifest)$/.test(entry.name)) continue;
      const path = NodePath.join(entry.parentPath, entry.name);
      const text = NodeFS.readFileSync(path, "utf8");
      const branded = text.replace(DISPLAY_NAME, () => {
        count += 1;
        return FORK_NAME;
      });
      if (branded !== text) NodeFS.writeFileSync(path, branded);
    }
    if (count === 0) throw new Error(`No "${OFFICIAL_NAME}" text found in ${directory}.`);
    console.log(`Renamed ${count} mentions in ${directory}.`);
  }
}

const [mode, repository] = process.argv.slice(2);
if (mode === "source") brandSource(repository);
else if (mode === "bundle") brandBundle();
else throw new Error("Pass source or bundle.");
