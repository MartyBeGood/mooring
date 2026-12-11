### fork: fix server tests on macOS

Upstream CI runs the server suite on Linux only, so these macOS-only failures never show there.

- macOS `TMPDIR` is a `/var` symlink to `/private/var`, so tests comparing `os.tmpdir()` paths with resolved ones failed; `apps/server/src/testUtils/tmpdir.setup.ts` resolves `TMPDIR` before every server test file.
- On a macOS-hosted server (the desktop's local backend), detached CLI jobs that are Apple binaries are not stopped when a session closes. Still failing on macOS 27.2.1: `ClaudeAgentSdkQueryRunner.test.ts` › "stops a job the CLI detached before a poll saw it when the session closes". `ps -E` hides the launch environment of Apple platform binaries, so `withMarker` in `ClaudeAdapter.ts` cannot find detached CLI jobs when the server runs on macOS; Linux remotes are unaffected.
