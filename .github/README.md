# Rain Code

An unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code) with a few changes of my own. It is not affiliated with or supported by T3 Tools. For the official app, use [their releases](https://github.com/pingdotgg/t3code/releases).

[Download the Windows installer](https://github.com/Rainnny7/t3code/releases/latest). It is not code-signed, so Windows may warn about it on first run. The app updates itself from this fork, and **Settings** switches it between stable and nightly.

It uses the same threads and settings as the official app, so only one of the two can be open at a time.

## Branches

| Branch    | Contents                                                       |
| --------- | -------------------------------------------------------------- |
| `stable`  | The newest official stable release plus the changes here       |
| `nightly` | An official nightly, updated once a day, plus all of `stable`  |
| `build/*` | Generated for each build. Overwritten every time, do not edit. |

## Making a change

Commit it to `stable` and push. Within the hour the sync merges it into `nightly` and releases both. To skip the wait, run [Fork sync](https://github.com/Rainnny7/t3code/actions/workflows/fork-sync.yml) by hand.

## When a sync conflicts

The branch stays on its last working version and an issue lists the files. To fix it, merge the release by hand and push:

```sh
git fetch https://github.com/pingdotgg/t3code.git tag v1.2.3 --no-tags
git switch stable
git merge v1.2.3
git push origin stable
```

For `nightly`, merge the nightly tag into `nightly`, then `stable` into `nightly`.

## How it works

- [`fork-sync.yml`](workflows/fork-sync.yml) runs [`fork/sync.mjs`](../fork/sync.mjs) every hour.
- [`fork-release.yml`](workflows/fork-release.yml) checks, builds and publishes one branch.
- [`fork/brand.mjs`](../fork/brand.mjs) applies the name, icons and update address during the build. The branches keep the official files, so branding never causes a conflict.
- [`fork/versions.mjs`](../fork/versions.mjs) numbers the builds. The first build on an official release keeps its version, and later ones look like `0.1.18-fork.1`.
