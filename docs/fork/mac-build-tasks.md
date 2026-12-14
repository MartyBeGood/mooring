### fork: mac build tasks

- `scripts/fork-build-mac.sh` is replaced by file tasks in `mise-tasks/mac/` (mise finds them without a `mise.toml`), one per step, so a step can run on its own, for instance to build the current checkout with an earlier release's archives. Each takes the release tag `vX.Y.Z-fork.N`, which sets the app version and the cache folder `~/Library/Caches/mooring-build/<tag>`, and needs macOS arm64:
  - `mac:archives <tag> [--archives <dir>]` downloads the release's Linux archives with `gh` (or copies them from a folder) into `<cache>/archives` and checks them against `SHA256SUMS`.
  - `mac:build <tag> [--src <dir>]` runs `vp i` and `build-desktop-artifact.ts` in `--src` (default: this checkout) with the version and archives of the tag, after unsetting stray `T3CODE_DESKTOP_*` variables; it needs `/Applications/Xcode.app`.
  - `mac:sign <tag>` signs the app ad hoc; `mac:verify <tag>` runs `fork:verify` from this checkout on the app and both archives; `mac:copy <tag>` quits Mooring and replaces `/Applications/Mooring.app`.
  - `mac:install <tag> [--archives <dir>] [--no-install]` does what the script did: it builds in a detached worktree `../mooring-build-<tag>` at the tag (removed on exit) by running the step scripts in order, and installs unless `--no-install`. It fetches a tag missing locally from `origin`.
- The tag is optional: without one, `_common.sh` asks `gh` for the latest published release of `MartyBeGood/mooring`.
- `script/mac/install` runs `mac:install` without mise: it parses the same arguments into the `usage_*` variables, sets `MISE_PROJECT_ROOT` and runs `mise-tasks/mac/install`, which calls the step scripts directly rather than through `mise run`. It still needs Vite+ or `pnpm`, Rust and `gh`.
- On a fresh machine `mac:build` and `mac:verify` install dependencies themselves (`vp i`, or `pnpm install` without a global `vp`), and `mac:build` selects the latest installed mise Rust for its own process when the `cargo` shim has no version set.
- The archive names carry the version, so a build that reuses a release's archives must use that release's tag and shows its version.
- `_common.sh` holds the shared tag parsing and is not executable, so mise does not list it.
- Behaviour change: the worktree build runs `fork:verify` from the current checkout's policy, not the tag's.
