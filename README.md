<p align="center">
  <img src="./assets/prod/black-universal-1024.png" width="128" height="128" alt="Mooring icon" />
</p>

<h1 align="center">Mooring</h1>

<p align="center">Unofficial fork of T3 Code, not affiliated with T3 Tools, Inc.</p>

Mooring is a personal, desktop-only (macOS arm64) fork of [T3 Code](https://github.com/pingdotgg/t3code). It drives agent sessions on remote machines over SSH and sends no usage data, identifiers, diagnostics, feedback or crash reports anywhere.

## Build

On an Apple Silicon Mac with Xcode, [mise](https://mise.jdx.dev), `gh` and the fork tag fetched locally:

```sh
mise run mac:install vX.Y.Z-fork.N
```

It builds `Mooring.app` for that tag in a temporary worktree, with the Linux server archives from the tag's GitHub release, signs it ad hoc, checks it with `fork:verify` and installs it to `/Applications`. Pass `--no-install` to only build it, or `--archives <dir>` to use local archives. Each step is also a task of its own (`mise tasks` lists them); see [the release runbook](./docs/operations/03_release.md).

## Releases

Push a `vX.Y.Z-fork.N` tag. `.github/workflows/fork-release.yml` verifies the tag, builds the `linux-x64` and `linux-arm64` server archives and publishes them as a GitHub release. See [the release runbook](./docs/operations/03_release.md).

## More

[FORK.md](./FORK.md) lists every change from upstream and how to rebase onto a new upstream tag.

The source code is licensed under the [MIT License](./LICENSE). The T3 Code name and branding belong to T3 Tools, Inc.; see [TRADEMARK.md](./TRADEMARK.md).
