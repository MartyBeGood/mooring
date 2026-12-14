# Release Runbook

Mooring releases are fork tags `vX.Y.Z-fork.N`: `X.Y.Z` is the upstream base tag and `N` counts the fork's releases on it. Use `-fork.N`, not `+fork.N`: the SSH launcher's `EXACT_ARCHIVE_VERSION` (`packages/ssh/src/tunnel.ts`) rejects build metadata.

## Publish the server archives

1. Commit on `main` and push it, then tag and push the tag: `git tag vX.Y.Z-fork.N && git push origin vX.Y.Z-fork.N`.
2. `.github/workflows/fork-release.yml` runs on the tag push. It checks the tag format, runs `fork-verify.yml` at the tag, builds `mooring-<version>-linux-x64.tar.gz` and `mooring-<version>-linux-arm64.tar.gz` on native runners (each checked by `fork-check-deps` and `fork-scan-artifacts`), and creates the GitHub release with both archives and `SHA256SUMS`. Publish waits for every job.
3. A failed run is rerun from the Actions tab; there is no manual dispatch. To change the release contents, push a new tag with the next `N`.

## Build the Mac app

On an Apple Silicon Mac with Xcode in `/Applications`, mise and the tag fetched:

```sh
mise run mac:install vX.Y.Z-fork.N
```

This builds `Mooring.app` in a temporary worktree at the tag under `~/Library/Caches/mooring-build/<tag>`, downloads and checks the release archives (or copies `--archives <dir>`), bundles them, signs the app ad hoc, runs `fork:verify` on the app and the archives, and installs it to `/Applications` unless `--no-install` is given.

Each step is a task of its own, so the current checkout can be built with an earlier release's archives. The app then carries that release's version, because the archive names must match it:

```sh
mise run mac:archives vX.Y.Z-fork.N   # skip if ~/Library/Caches/mooring-build/<tag>/archives is already there
mise run mac:build vX.Y.Z-fork.N      # --src <dir> builds another tree
mise run mac:sign vX.Y.Z-fork.N
mise run mac:verify vX.Y.Z-fork.N
mise run mac:copy vX.Y.Z-fork.N       # quits Mooring and replaces /Applications/Mooring.app
```

## Signing

Builds are signed ad hoc (`codesign --force --deep -s -`), without a Developer ID or provisioning profile, and are not notarized. Ad hoc signing may drop the entitlements and the passkey capability the provisioning profile grants, so check the microphone, camera and in-app browser passkeys by hand after a build. The bundle version (`CFBundleShortVersionString`, `CFBundleVersion`) is the numeric `X.Y.Z`, the same for every `fork.N` on one base tag.
