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

### fork: remove telemetry

- Server analytics is a no-op: `AnalyticsService.layer` (`apps/server/src/telemetry/AnalyticsService.ts`) keeps the service interface for its many callers, but `record` returns `false` and `flush` and `recordOwners` do nothing. The PostHog delivery code, the `ingest.t3.codes` host and key, and the analytics use of the `T3CODE_TELEMETRY_*` settings is gone (`T3CODE_TELEMETRY_ENABLED` survives because relay tracing still reads it until Phase 3; `T3CODE_TELEMETRY_CHANNEL` and `__T3CODE_TELEMETRY_CHANNEL__` survive as the release channel).
- The install identity is gone: `telemetry/Identify.ts` (anonymous id file, device and T3 Connect owner ids) is deleted, along with `ServerConfig.anonymousIdPath`.
- Agent feedback no longer leaves the machine: delivery goes through the no-op analytics, so reports stay in the local `agent_feedback` table with `sent = 0`. The mode defaults to `off` and the switch is hidden, because the server no longer advertises the `agentFeedback` capability (`ServerEnvironment.ts`), which hides the Labs row and its settings search item. The Labs copy "Agents send no feedback to the T3 team." stays but is unreachable.
  An `agentFeedback.mode` already set to `on-request` or `auto` in `settings.json` (for example carried over from an upstream install, since Mooring still shares `~/.t3` until the branding phase) stays active: the `t3_feedback` MCP tool, the approval card and `t3 feedback` still say "T3 team", but reports stay local; set the mode to `off` in `settings.json` to switch it off.
  This feedback copy and `docs/user/cli.md:52` still promise sending; they are left for the branding phase.
- Clients no longer mint or send a device id: `ClientCapabilities.AnalyticsDevice` is deleted, the web client no longer writes `t3code:analytics-device-id` to localStorage, and the `clientDevice` query parameter is no longer sent. An existing localStorage value is left alone and never read. The server still reads `clientDevice` (`readClientOwners` in `ws.ts`) and the T3 Connect `clientOwner` hash is still sent, until Phase 3.
- The server never exports OTLP: the trace, metric and log exporters and `OtlpExportFailures` are deleted, `cli/config.ts` no longer resolves endpoints, and browser traces posted to `/api/observability/v1/traces` are only collected locally (always 204). The local trace file, `BrowserTraceCollector` and `TraceDiagnostics` stay, and logs inside a span always attach as span events. `T3CODE_OTLP_{TRACES,METRICS,LOGS}_URL`, `OTEL_EXPORTER_OTLP_*`, the desktop bootstrap URLs and the persisted `observability` settings are ignored for export. Inert leftovers: the `otlp*` fields in `ServerConfig` (the URLs are always `undefined`), the contracts settings and the desktop config, and the `T3CODE_OTLP_HEADERS`/`T3CODE_OTLP_PROTOCOL`/`T3CODE_OTLP_EXPORT_INTERVAL_MS` env keys. The server config still parses `T3CODE_OTLP_HEADERS` and `T3CODE_OTLP_PROTOCOL` (inert), so a malformed value still fails startup. `http.ts` still imports `OtlpTracer` for the `TraceData` type of the local browser trace decoder.
- The desktop never exports OTLP either: `DesktopObservability.ts` logs to `consolePretty` plus span events and writes only the local `desktop.trace.ndjson`, whatever `T3CODE_OTLP_*_URL`, `OTEL_EXPORTER_OTLP_*` or the persisted settings say. It still reads `OTEL_*` for the resource attributes and logs their warnings. The OTLP `resource` (service name, version, host name, release channel) is gone with the exporters. `OtelEnvironment.resolveSignalEndpoint` is deleted from `packages/shared`; `OtelEnvironment.load` still parses the per-signal endpoints, which nothing reads any more. The desktop `otlp*` config fields stay as inert leftovers. `makeLocalFileTracer`'s `delegate` option (`packages/shared/src/observability.ts`) has no production caller any more; kept to keep the diff small.
- The OTLP endpoint check is gone: the `server.checkOtlpEndpoint` RPC (an outbound probe of a user-entered URL), its schemas, permission entry, client command and the `OtlpEndpointCheck` service are deleted, and the server no longer advertises the `otlpEndpointCheck` capability. The optional `otlpEndpointCheck` key in the environment capabilities contract (`packages/contracts/src/environment.ts`) stays as an inert leftover.
- The "OpenTelemetry export" settings form (`TelemetryExportSettings.tsx`) and its settings search item are removed from Diagnostics; its strings are pruned from every web catalog. The persisted `otlp*` settings it edited stay in the contracts as inert leftovers.
- Desktop telemetry is kept: `DesktopTelemetryPublisher` and `DesktopRendererHistory` only stream power and renderer samples over an inherited pipe to the local backend (`DesktopBackendManager.ts` → `apps/server/src/resourceTelemetry/DesktopTelemetryReceiver.ts`) and make no outbound call.
- The "we collect usage data" copy is gone: `TelemetryNotice` on the Welcome page, the telemetry wording of the Settings > Legal privacy-policy row (it now has no description) and `managedTelemetryOffMessage`. `docs/user/telemetry.md` and `docs/internals/08_product-analytics.md` are deleted with their links, the FAQ answer and the OTLP line in `docs/user/diagnostics.md` and the OTLP endpoints bullet in `docs/operations/04_observability.md`.
- The rest of `docs/operations/04_observability.md` (OTLP export, the local OTLP stack, kill switches) is stale, and `docs/user/managed-policy.md` still says `telemetry: false` disables "product usage data and relay tracing" (the key is inert for analytics and still gates relay tracing until Phase 3). Both are kept to keep the rebase diff small.
- Crash-reporting audit (2026-12-11): `rg -n -i "crashReporter|sentry|bugsnag|crashpad|submitURL|uploadToServer" apps/desktop apps/web apps/server packages --glob '!**/node_modules/**' --glob '!**/*.test.*' --glob '!**/*.graphql'` found no `crashReporter` start and no upload URL. The hits are unrelated: identifiers that contain "sentry" case-insensitively (`addsEntry`, `ServerProcessDiagnosticsEntry`, `isEntrypoint` and the like), the `CHROME_CRASHPAD_PIPE_NAME` env var that `antigravityAuthSupport.ts` strips, and the "Check for Sentry issues" placeholder in the scheduled-task form.
- Deferred to Phase 3: relay tracing (`packages/shared/src/relayTracing.ts`, `apps/server/src/cloud/relayTracing.ts`, `apps/web/src/lib/runtime.ts`, the desktop `installRelayTelemetryEnabled`) with the `T3CODE_TELEMETRY_ENABLED`/`DO_NOT_TRACK` plumbing that feeds it, and the `clientOwner`/T3 Connect owner hash.
- Size: 67 files, +282/-3658 lines (49 files and +281/-2745 outside i18n catalogs and docs). The ~15-file guideline is exceeded because the OTLP endpoint check spans contracts, client-runtime, server and web, and every removed string touches all 11 i18n catalogs.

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
