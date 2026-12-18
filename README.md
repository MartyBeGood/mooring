<p align="center">
  <img src="./assets/prod/black-universal-1024.png" width="128" height="128" alt="Mooring icon" />
</p>

<h1 align="center">MOORING</h1>

<p align="center"><b>M</b>ultiplex · <b>O</b>rchestrate · <b>O</b>ffload · <b>R</b>ead · <b>I</b>nspect · <b>N</b>avigate · <b>G</b>it</p>

<p align="center">Unofficial fork of T3 Code, not affiliated with T3 Tools, Inc.</p>

Mooring ties your coding agents up where the work lives. It multiplexes agent sessions across remote machines over SSH, orchestrates them and offloads the heavy lifting, leaving you free to read what they did, inspect the diffs, navigate the code and land it in git.

It is a personal, desktop-only (macOS arm64) fork of [T3 Code](https://github.com/pingdotgg/t3code), and it keeps to itself: no usage data, identifiers, diagnostics, feedback or crash reports leave your machine.

## What T3 Code has that Mooring doesn't

- Mobile apps (iOS and Android) and Windows and Linux desktop releases
- The hosted web app at app.t3.codes and T3 Connect: account sign-in, relay, managed tunnels and guest links
- Tailscale integration
- Updates of any kind: no app, server or remote self-update; install a newer Mooring build instead
- Usage analytics, crash reporting, OpenTelemetry export and agent feedback
- The npm package and install scripts (`npx t3`, `install.sh`) and a standalone background service
- Server downloads on SSH remotes: Mooring uploads the server bundled in the app over SSH
- The GitHub star prompt and in-app issue triage

## Build

On an Apple Silicon Mac with Xcode, [Vite+](https://viteplus.dev/guide/), Rust (`rustup target add aarch64-apple-darwin`) and a signed-in `gh`, run `vp i` once in the checkout, then:

```sh
script/mac/install                  # the latest published release; with mise: mise run mac:install
script/mac/install vX.Y.Z-fork.N    # a given release; fetched from origin if missing locally
```

It builds `Mooring.app` for the tag in a temporary worktree, with the Linux server archives from the tag's GitHub release, signs it ad hoc, checks it with `fork:verify` and installs it to `/Applications`. Pass `--no-install` to only build it, or `--archives <dir>` to use local archives. Each step is also a task of its own (`mise tasks` lists them); see [the release runbook](./docs/operations/03_release.md).

## Releases

Push a `vX.Y.Z-fork.N` tag. `.github/workflows/fork-release.yml` verifies the tag, builds the `linux-x64` and `linux-arm64` server archives and publishes them as a GitHub release. See [the release runbook](./docs/operations/03_release.md).

## More

[FORK.md](./FORK.md) lists every change from upstream and how to rebase onto a new upstream tag.

The source code is licensed under the [MIT License](./LICENSE). The T3 Code name and branding belong to T3 Tools, Inc.; see [TRADEMARK.md](./TRADEMARK.md).
