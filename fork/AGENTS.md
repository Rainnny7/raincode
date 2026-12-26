# Keeping up with T3 Code

How to fix what the sync reports. Ask before you push: a push to `stable` or `nightly` publishes a release within the hour.

- `stable` and `nightly` hold official code plus this fork's own changes, and nothing else.
- Official pull requests live on `pr/<number>` branches, one commit each. `pulls.json` lists them in the order they are added.
- Both branches are only ever moved forward. Never force-push them.

Work in a separate checkout, so the main one stays on `stable`:

```sh
git fetch origin
git worktree add --detach ../raincode-fix origin/nightly
cd ../raincode-fix
```

Remove it when you are done.

## An official release conflicts

The issue names the release, the files, and which of our changes touched them. Keep the official version of the file and add our change back to it.

```sh
git fetch --no-tags https://github.com/pingdotgg/t3code.git tag v1.2.3-nightly.20270101.1
git merge v1.2.3-nightly.20270101.1
node fork/resolve-catalogs.mjs
# Fix the other conflicts and finish the merge, then:
vp i && vp fmt && vp run check && vp test run fork/ apps/desktop/src/app
git push origin HEAD:nightly
```

For `stable`, start from `origin/stable` and merge the stable release instead. If `nightly` still conflicts too, fix it first: the sync then brings `stable` up to date with the same result.

Two things to know:

- `resolve-catalogs.mjs` merges the translation files as the sync does, by keeping the messages of both sides. What it leaves is a message that both sides changed.
- A fix that only newer official code needs goes on `nightly`. It reaches `stable` with the release it belongs to.

## A pull request is left out

The build shipped without it. See what fits right now:

```sh
node fork/add-pulls.mjs nightly origin/nightly
```

Rebuild its branch on the current `nightly`:

```sh
git cherry-pick --no-commit origin/pr/12345
node fork/resolve-catalogs.mjs
# Fix the other conflicts or the failing check, then:
vp i && vp fmt && vp run check
git add --all
git commit --author "$(git log -1 --format='%an <%ae>' origin/pr/12345)" -m "fix(web): what it does"
git push --force origin HEAD:refs/heads/pr/12345
```

- The branch must end in **one** commit with the whole change, because only its last commit is used.
- When it `needs` another pull request, cherry-pick and commit that one first, then this one on top. Do the same when it conflicts with one listed before it, and add that to `needs`.
- Do not write `pingdotgg/t3code#12345` or a link to it in commits or issues. GitHub posts each one on the official pull request.
- `pr/12345` is used for every channel it lists. If `stable` needs an older version, put that on `pr/12345-stable`. It is tried first, then `pr/12345`, so delete it once `stable` has moved past it.
- `agentContextBudget.json` holds measured sizes. Take the value its failing test prints.

The next sync, within the hour, starts a new build and closes the issue.

To drop one instead, remove it from `pulls.json` and from the list in `.github/README.md` on `stable`, then delete its branch. Do that too once both channels have it officially.

## Adding or updating a pull request

Read the whole diff first, and again for every update. The branch holds a reviewed copy, so new commits from the author are never picked up by themselves.

```sh
git fetch https://github.com/pingdotgg/t3code.git pull/12345/head
git merge --squash FETCH_HEAD   # On a checkout of nightly, or of stable if it should be in both.
```

Commit and push it to `pr/12345` as above, add it to `pulls.json` and to the list in `.github/README.md`, and push `stable`.
