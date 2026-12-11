# Mooring fork

Mooring is a private, desktop-only (macOS arm64) fork of [T3 Code](https://github.com/pingdotgg/t3code). It drives agent sessions on remote machines over SSH and sends no usage data, identifiers, diagnostics, feedback or crash reports anywhere.

The fork is a patch queue: a few `fork:` commits on top of an upstream stable tag (`vX.Y.Z`, never nightly). It is rebased onto each new stable tag, never merged.

| Constant               | Value                      |
| ---------------------- | -------------------------- |
| Product name           | Mooring                    |
| CLI/server binary      | `mooring`                  |
| Remote state dir       | `~/.local/state/mooring`   |
| Bundled remote targets | `linux-x64`, `linux-arm64` |
| Base tag               | `v0.1.15`                  |

## For agents

Mobile, marketing, the docs site, the relay and Tailscale are deleted here, so the AGENTS.md "Hit every surface" entries for `apps/mobile`, `apps/mobile-nitro`, `apps/marketing` and Tailscale do not apply.
The fork's invariants in this file win over AGENTS.md where they conflict.

## Patches and deviations

### fork: remove out-of-scope apps

- Deleted `apps/mobile`, `apps/mobile-nitro`, `apps/marketing`, `apps/docs`, `infra/relay`, `infra/task-cache` and `packages/tailscale`, with their scripts, patches and workflows. `scripts/fork-redelete.sh` lists every deleted path (checked against `git diff --diff-filter=D`).
- Tailscale integration is a non-goal. Its call sites are cut where they import the package: Tailscale Serve in the server, the desktop backend and `t3 pair --tailscale`; tailnet discovery in `RemoteOpenTargets`; the Tailscale endpoint provider in the desktop; `dev --share`/`--built` in `scripts/dev-runner.ts`.
- Tailscale leftovers, kept to keep the diff small (UI and settings removal is Phase 3):
  - `t3 serve --tailscale-serve`, `--tailscale-serve-port` and `T3CODE_TAILSCALE_SERVE(_PORT)` are still accepted and ignored (`apps/server/src/cli/config.ts`).
  - `ManagedLimits` still refuses startup when `tailscaleServeEnabled` is set under a remote-restricting managed policy (`apps/server/src/policy/managedLimits.ts`).
  - Settings still shows an "Enable Tailscale HTTPS" row with no control and stale copy.
  - Behaviour change: `isUsableLanIpv4Address` (`DesktopServerExposure.ts`) now accepts 100.64/10, so a VPN-only Mac advertises its 100.x address as a local-network endpoint; intended for WireGuard and headscale.
- `scripts/knip-check.ts` no longer checks unused exports in `packages/shared` and `packages/client-runtime`: restoring them reports 178 exports in 53 files that only mobile used; revisit when those packages are pruned.
- The ~15-file guideline is exceeded (44 touched files outside the deletions): the Tailscale call-site cuts plus config, and four upstream files touched only to satisfy knip.
- The shared remote build cache (`infra/task-cache`, `.task-cache.json`) is gone; `vite.config.ts` keeps only the local task cache.
- Upstream's release and preview pipelines (`release.yml`, `release-desktop.yml`, `web-preview.yml`, `desktop-macos-preview*.yml`, AUR, mobile, relay) are deleted with the `.github/scripts` that only they used. They publish to npm, AUR, Vercel and upstream's update channels. The fork's own release workflow comes with the branding patch.
- References to deleted paths in lint globs, `.gitignore`, CI sparse-checkout patterns, `scripts/check-changed.ts`, `.github/scripts/ci-changes.cjs`, `pnpm-workspace.yaml` `allowedVersions`, oxlint rule fixtures and prose docs are left in place on purpose to keep the rebase diff small.

### fork: fix server tests on macOS

Upstream CI runs the server suite on Linux only, so these macOS-only failures never show there.

- macOS `TMPDIR` is a `/var` symlink to `/private/var`, so tests comparing `os.tmpdir()` paths with resolved ones failed; `apps/server/src/testUtils/tmpdir.setup.ts` resolves `TMPDIR` before every server test file.
- The Git lane test in `GitVcsDriverCore.test.ts` waited with `TestClock.adjust`, which does not wait for the real filesystem I/O that resolves git on macOS before each spawn; it now takes the six expected starts from its queue.
- The checkpoint bulk staging tests in `GitVcsDriver.test.ts` looked for the bulk-checkin pack in `<objdir>/pack`, but the `core.fsyncMethod=batch` that macOS checkpoints use nests it in a `tmp_objdir-bulk-fsync-*` directory; they now search the private object directory recursively.
- On a macOS-hosted server (the desktop's local backend), detached CLI jobs that are Apple binaries are not stopped when a session closes. Still failing on macOS 27.2.1: `ClaudeAgentSdkQueryRunner.test.ts` › "stops a job the CLI detached before a poll saw it when the session closes". `ps -E` hides the launch environment of Apple platform binaries, so `withMarker` in `ClaudeAdapterV2.ts` cannot find detached CLI jobs when the server runs on macOS; Linux remotes are unaffected.

## Rebasing onto a new upstream tag

Run the redelete script and `vp i` after every rebase, including a clean one, because upstream may add new files under deleted directories.

```sh
git fetch upstream --tags
git rebase --onto vNEW vOLD main
# Only on a modify/delete conflict stop:
scripts/fork-redelete.sh
git diff --name-only --diff-filter=U   # must print nothing; else resolve those content conflicts by hand first
git add -A && GIT_EDITOR=: git rebase --continue
# Always after the rebase:
scripts/fork-redelete.sh && vp i
# Only if that changed anything:
git add -A && git commit --fixup ":/^fork: remove out-of-scope apps"
GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash vNEW
```
