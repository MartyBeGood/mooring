# Release Runbook

Mooring releases are fork tags `vX.Y.Z-fork.N`: `X.Y.Z` is the upstream base tag and `N` counts the fork's releases on it. Use `-fork.N`, not `+fork.N`: the SSH launcher's `EXACT_ARCHIVE_VERSION` (`packages/ssh/src/tunnel.ts`) rejects build metadata.

## Publish the server archives

1. Commit on `main` and push it, then tag and push the tag: `git tag vX.Y.Z-fork.N && git push origin vX.Y.Z-fork.N`.
2. `.github/workflows/fork-release.yml` runs on the tag push. It checks the tag format, runs `fork-verify.yml` at the tag, builds `mooring-<version>-linux-x64.tar.gz` and `mooring-<version>-linux-arm64.tar.gz` on native runners (each checked by `fork-check-deps` and `fork-scan-artifacts`), and creates the GitHub release with both archives and `SHA256SUMS`. Publish waits for every job.
3. A failed run is rerun from the Actions tab; there is no manual dispatch. To change the release contents, push a new tag with the next `N`.

## Build the Mac app

On an Apple Silicon Mac with Xcode in `/Applications`, Vite+ (or just `pnpm`), Rust and a signed-in `gh`; the tasks install dependencies themselves:

```sh
mise run mac:install vX.Y.Z-fork.N   # without mise: script/mac/install vX.Y.Z-fork.N
```

Every `mac:*` task defaults to the latest published release when no tag is given; `mac:install` fetches a tag missing locally from `origin`. This builds `Mooring.app` in a temporary worktree at the tag under `~/Library/Caches/mooring-build/<tag>`, downloads and checks the release archives (or copies `--archives <dir>`), bundles them, signs the app ad hoc, runs `fork:verify` on the app and the archives, and installs it to `/Applications` unless `--no-install` is given.

Each step is a task of its own, so the current checkout can be built with an earlier release's archives. The app then carries that release's version, because the archive names must match it:

```sh
mise run mac:archives vX.Y.Z-fork.N   # skip if ~/Library/Caches/mooring-build/<tag>/archives is already there
mise run mac:build vX.Y.Z-fork.N      # --src <dir> builds another tree
mise run mac:sign vX.Y.Z-fork.N
mise run mac:verify vX.Y.Z-fork.N
mise run mac:copy vX.Y.Z-fork.N       # quits Mooring and replaces /Applications/Mooring.app
```

## Build the Windows app

Untested: Windows is outside the fork's scope (see `FORK.md`), and these steps have not been run on Windows yet. They use upstream's Windows build path in `scripts/build-desktop-artifact.ts`, plus the bundled server archives.

Limits of a Windows build at the time of writing (2026-12-14, `v0.1.15-fork.4`):

- No WSL support: do not pass `--wsl-runtime`. `wslRuntimeArchiveStem` still expects a `t3` archive, so staging a Mooring archive fails.
- The installer is unsigned, so SmartScreen warns on first run (More info, then Run anyway).

Prerequisites (PowerShell):

1. Git, with long paths enabled when cloning.
2. The GitHub CLI (`gh`), signed in, to download the release's server archives.
3. Vite+, which provides the pinned Node and pnpm: `irm https://vite.plus/ps1 | iex`.
4. Rust from <https://rustup.rs>, then `rustup target add x86_64-pc-windows-msvc` (`aarch64-pc-windows-msvc` on ARM).
5. Python 3 (node-gyp).
6. Visual Studio Build Tools with the "Desktop development with C++" workload, a Windows SDK, the MSVC build tools and the Spectre-mitigated libraries for your architecture.

The build checks Rust, Python and MSVC before it starts and names what is missing.

Build:

```powershell
git clone -c core.longpaths=true https://github.com/MartyBeGood/mooring.git
cd mooring
git checkout vX.Y.Z-fork.N
vp i
gh release download vX.Y.Z-fork.N -R MartyBeGood/mooring -D ..\mooring-archives
vp run dist:desktop:artifact --platform win --target nsis --arch x64 --build-version X.Y.Z-fork.N --server-archives ..\mooring-archives
```

The build checks the archives against `SHA256SUMS` and bundles them, as on the Mac, so SSH remotes install the server from the app. A build without `--server-archives` cannot connect to SSH environments. Use `--arch arm64` on Windows on ARM. Leave out `--signed` (it needs Azure Trusted Signing). The installer is `release/Mooring-X.Y.Z-fork.N-x64.exe`, and the unpacked app is in `release/win-unpacked`.

Verify, then install by running the `.exe`:

```powershell
vp run fork:verify -- release/win-unpacked/resources
```

`fork:verify` runs the dependency check and the artifact scan; the egress test runs on Linux only.

## Signing

Builds are signed ad hoc (`codesign --force --deep -s -`), without a Developer ID or provisioning profile, and are not notarized. Ad hoc signing may drop the entitlements and the passkey capability the provisioning profile grants, so check the microphone, camera and in-app browser passkeys by hand after a build. The bundle version (`CFBundleShortVersionString`, `CFBundleVersion`) is the numeric `X.Y.Z`, the same for every `fork.N` on one base tag.
