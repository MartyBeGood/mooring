# Mooring fork

Mooring is a personal, desktop-only (macOS arm64) fork of [T3 Code](https://github.com/pingdotgg/t3code). It drives agent sessions on remote machines over SSH and sends no usage data, identifiers, diagnostics, feedback or crash reports anywhere.

The fork is a patch queue: a few `fork:` commits on top of an upstream stable tag (`vX.Y.Z`, never nightly). It is rebased onto each new stable tag, never merged.

| Constant                  | Value                                                          |
| ------------------------- | -------------------------------------------------------------- |
| Product name              | Mooring                                                        |
| CLI/server binary         | `mooring`                                                      |
| State dir (local, remote) | `~/.local/state/mooring`                                       |
| Electron userData         | `<appData>/mooring`, dev `<appData>/mooring-dev`               |
| macOS bundle id           | `io.github.martybegood.mooring`                                |
| URL schemes               | `mooring`, dev `mooring-dev`                                   |
| Version and tag           | `X.Y.Z-fork.N`, tag `vX.Y.Z-fork.N`                            |
| Repository                | `MartyBeGood/mooring`                                          |
| Disclaimer                | Unofficial fork of T3 Code, not affiliated with T3 Tools, Inc. |
| Bundled remote targets    | `linux-x64`, `linux-arm64`                                     |
| Base tag                  | `v0.1.17`                                                      |

## For agents

Mobile, marketing, the docs site, the relay and Tailscale are deleted here, so the AGENTS.md "Hit every surface" entries for `apps/mobile`, `apps/mobile-nitro`, `apps/marketing` and Tailscale do not apply.
The AGENTS.md "Connection modes: remote/relay" entry no longer applies: there is no relay or tunnel; only local, LAN, SSH and manual endpoints remain.
The hosted `app.t3.codes` web surface no longer exists in the fork, so the AGENTS.md mentions of it ("Multi-surface") do not apply.
Mooring's live state is `~/.local/state/mooring` (desktop userData `~/Library/Application Support/mooring`), separate from upstream's `~/.t3`. The AGENTS.md "Writing to the live install" rule applies to `~/.local/state/mooring/userdata` too; its `~/.t3/userdata` warning now concerns an upstream T3 Code install only. Dev servers (`scripts/dev-runner.ts`) still default to `~/.t3/dev`.
The fork's invariants in this file win over AGENTS.md where they conflict.

## Notes per patch

Each `fork:` commit has a notes file with its decisions, deviations and leftovers. Read the matching one before you change that area, and update it in the same commit.

| File                                                                         | Read it for                                                                                         |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [remove-out-of-scope-apps.md](docs/fork/remove-out-of-scope-apps.md)         | what was deleted (mobile, marketing, docs site, relay, Tailscale) and which leftovers stay          |
| [fix-server-tests-on-macos.md](docs/fork/fix-server-tests-on-macos.md)       | a server test fails on macOS                                                                        |
| [remove-telemetry.md](docs/fork/remove-telemetry.md)                         | analytics, OTLP export, feedback or crash reporting                                                 |
| [remove-t3-connect.md](docs/fork/remove-t3-connect.md)                       | cloud, Clerk, relay, hosted web app, guest links, pairing, or decoding data from an upstream server |
| [ship-server-archive-over-ssh.md](docs/fork/ship-server-archive-over-ssh.md) | SSH launch, the remote home, server archives                                                        |
| [disable-auto-update.md](docs/fork/disable-auto-update.md)                   | update UI, commands or capabilities, runtime installs                                               |
| [anonymous-public-fetches.md](docs/fork/anonymous-public-fetches.md)         | an outbound HTTP call, trace headers, cookies, referrers                                            |
| [privacy-guards.md](docs/fork/privacy-guards.md)                             | `fork:verify`, the egress test, the artifact and dependency denylists                               |
| [branding.md](docs/fork/branding.md)                                         | names, icons, identity, state paths, URL schemes, client copy, the generated rename, releases       |
| [mac-build-tasks.md](docs/fork/mac-build-tasks.md)                           | `mise-tasks/mac/`, `script/mac/install`                                                             |
| [outbound-calls.md](docs/fork/outbound-calls.md)                             | every host Mooring contacts; table A is the egress allowlist                                        |

## Rebasing onto a new upstream tag

The last commit, `fork: apply display branding (generated)`, is the output of `scripts/fork-brand.ts`. Never edit or rebase it: drop it, work on the commits before it, and generate it again. New fork commits go before it too, with upstream's names in display text.

Run the redelete script and `vp i` after every rebase, including a clean one, because upstream may add new files under deleted directories.

```sh
git fetch upstream --tags
scripts/fork-overlap.sh vOLD vNEW      # which fork commits can conflict
git log -1 --format=%s main            # must be the generated commit, which main^ leaves out
git switch -c port-X.Y.Z main^
git rebase --onto vNEW vOLD
# Only on a modify/delete conflict stop:
scripts/fork-redelete.sh
git diff --name-only --diff-filter=U   # must print nothing; else resolve those content conflicts by hand first
git add -A && GIT_EDITOR=: git rebase --continue
# Always after the rebase:
scripts/fork-redelete.sh && vp i
# Only if that changed anything (the script stages its deletions, so unstage them first):
git reset -q
# The paths under "# fork: branding" in the script; skip this commit when nothing is staged:
git diff --name-only --diff-filter=D | grep -E '^scripts/(install\.|npm-launcher/|build-npm-launcher)' | xargs git add --
git commit --fixup ":/^fork: branding"
git add -A && git commit --fixup ":/^fork: remove out-of-scope apps"
GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash vNEW
# Translations of messages the fork removed or reworded; commit changes as a fixup of the commit that owns the message:
node scripts/fork-catalog-sync.ts
# The generated commit:
node scripts/fork-brand.ts
git diff                               # read it: is anything renamed that a machine reads?
git add -A && git commit -m "fork: apply display branding (generated)"
```

- `README.md` and `docs/operations/03_release.md` are the fork's own: on a conflict, keep the fork's version (`git checkout --theirs <file>`; during a rebase, `--theirs` is the fork commit being replayed).
- Catalogs: on a conflict run `git checkout --ours <catalogs>`, which during a rebase is upstream's version with the translations of the earlier fork commits. Then `node scripts/fork-catalog-sync.ts --from REBASE_HEAD` drops stale keys and takes the translations the commit being replayed adds. It lists messages neither side has; `--add` adds those in English for you to translate. Never commit the output of `gt generate`: its order differs.
- Tests: run the suite in parts with `vp test run --reporter=json --outputFile=<file>` (the server suite with `--shard=1/3` and so on) and pass the files to `scripts/fork-test-report.ts`. It prints only failures that are not in `scripts/fork-known-failures.json`, the ones upstream has on macOS too.
- To release, tag the rebased `main` as `vX.Y.Z-fork.N` with the new base version (see `docs/operations/03_release.md`). `mise run mac:install <tag>` then builds the `.app` and runs `fork:verify` on it and both Linux archives; the egress test runs in the fork-verify workflow.
