# Install Mooring

Mooring is an unofficial, macOS-only fork of T3 Code that runs coding agents on your Mac or on remote Linux machines over SSH. Install the desktop app on your Mac; it sets up remote machines for you.

## Requirements

- An Apple Silicon Mac. There are no Windows, Linux or Intel Mac builds.
- At least one installed, authenticated coding agent (provider) before starting a thread. You can launch Mooring first and set up providers from the [Welcome page](./welcome-page.md) or **Settings → Providers**.

## Desktop app

Mooring is built from source. On an Apple Silicon Mac with Xcode in `/Applications`, [Vite+](https://viteplus.dev/guide/), Rust (`rustup target add aarch64-apple-darwin`) and the GitHub CLI (`gh`, signed in), check out [MartyBeGood/mooring](https://github.com/MartyBeGood/mooring) and build the latest release:

```bash
vp i
script/mac/install
```

With [mise](https://mise.jdx.dev), `mise run mac:install` does the same. Pass a tag (`script/mac/install vX.Y.Z-fork.N`) to build an older release. This downloads that release's Linux server archives, builds and signs `Mooring.app`, checks it, and installs it to `/Applications`. Mooring does not update itself: to update, build and install a newer tag.

### The `mooring` command

The desktop app bundles the `mooring` command and installs it to `~/.local/bin` on first launch (manage it anytime under **Settings → About → mooring command**). Use **Add to PATH** if needed, then open a new terminal.

| Task                               | Command                                                                      |
| ---------------------------------- | ---------------------------------------------------------------------------- |
| Open a folder in the desktop app   | `mooring app` (or `mooring app ../my-project`)                               |
| Start a server without the desktop | `mooring serve`                                                              |
| Reclaim database space             | `mooring doctor` ([Details](./background-service.md#reclaim-database-space)) |

If `mooring` reports a server is already running, connect with `mooring pair` or pass a separate `--base-dir`. Run `mooring --help` for all commands. You can also drag folders from your file manager onto the desktop sidebar.

## Remote machines

Add a Linux machine (x86_64 or ARM64) under **Settings → Environments → Add environment → SSH** with its SSH address or alias. Mooring copies its own server to the machine over that SSH connection and starts it there; the machine needs `tar`, `gzip` and `sha256sum` or `shasum`, but no internet access. Install provider CLIs on that machine. See [Remote access](./remote-access.md).

## Providers

Open **Settings → Providers** (web or desktop), select the environment, and enable the providers you use. Installation and sign-in always happen on the **environment's machine**.

| Provider         | Install and authenticate                                                                                                                | Guide                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **Codex**        | **Set up** on the Welcome page installs [Codex CLI](https://developers.openai.com/codex/cli) and signs in, or run `codex login`.        | [Codex](./providers-codex.md)             |
| **Claude**       | **Set up** on the Welcome page installs [Claude Code](https://claude.com/product/claude-code) and signs in, or run `claude auth login`. | [Claude](./providers-claude.md)           |
| **Grok Build**   | Enable Grok Build and sign in in Settings, or set `CURSOR_API_KEY`.                                                                     | [Grok Build](./providers-grok.md)         |
| **Antigravity**  | **Set up** on the Welcome page installs Google's CLI (or the managed runtime) and signs in with Google.                                 | [Antigravity](./providers-antigravity.md) |
| **OpenCode**     | Install [OpenCode](https://opencode.ai) and run `opencode auth login`.                                                                  | [OpenCode](./providers-opencode.md)       |
| **Kiro**         | Install [Kiro CLI](https://kiro.dev/docs/cli/) and run `kiro-cli login`.                                                                | [Kiro](./providers-kiro.md)               |
| **Pi**           | Install [Pi](./providers-pi.md) (Node.js 22.19+) and run `pi` → `/login`.                                                               | [Pi](./providers-pi.md)                   |
| **Muse Code**    | Install [Muse Code](https://dev.meta.ai/docs/muse-code) and run `muse login`.                                                           | [Muse Code](./providers-muse.md)          |
| **fx**           | Install [fx](https://fx.sh) and run `fx login`.                                                                                         | [fx](./providers-fx.md)                   |
| **ACP Registry** | Add GitHub Copilot and other agents in **Settings → Providers → Add provider → Show more**.                                             | [ACP](./providers-acp.md)                 |

- **Binary path**: If a CLI isn't on the server's `PATH` (common with version managers), set **Binary path** in the provider's settings.
- **Updates**: Click **Update now** on outdated provider cards (supports Homebrew, mise `latest`, npm/pnpm/Yarn/Bun/Volta/Vite+, or the CLI's own updater; update Nix, Chocolatey, or pinned mise installs manually).
- **Multiple instances**: Add extra provider instances for separate accounts, API keys, or custom endpoints (mark secret env vars as sensitive).

### Provider check timeouts

If a working CLI times out during Mooring's readiness check, increase its probe deadline (in milliseconds) in the server's environment (or systemd override / `service.env`) and restart:

```bash
T3CODE_CODEX_PROBE_TIMEOUT_MS=60000 T3CODE_CLAUDE_PROBE_TIMEOUT_MS=60000 mooring serve
```

| Provider     | Environment variable                   |
| ------------ | -------------------------------------- |
| Codex        | `T3CODE_CODEX_PROBE_TIMEOUT_MS`        |
| Claude       | `T3CODE_CLAUDE_PROBE_TIMEOUT_MS`       |
| Grok Build   | `T3CODE_CURSOR_PROBE_TIMEOUT_MS`       |
| Antigravity  | `T3CODE_ANTIGRAVITY_PROBE_TIMEOUT_MS`  |
| Kiro         | `T3CODE_KIRO_PROBE_TIMEOUT_MS`         |
| fx           | `T3CODE_FX_PROBE_TIMEOUT_MS`           |
| Pi           | `T3CODE_PI_PROBE_TIMEOUT_MS`           |
| Muse Code    | `T3CODE_MUSE_PROBE_TIMEOUT_MS`         |
| OpenCode     | `T3CODE_OPENCODE_PROBE_TIMEOUT_MS`     |
| ACP Registry | `T3CODE_ACP_REGISTRY_PROBE_TIMEOUT_MS` |

## Next steps

- [User guide index](./README.md): overview of how Mooring works.
- [Working with threads](./thread-sidebar.md): start tasks and organize parallel work.
- [Permission modes](./permission-modes.md): control when agents ask before acting.
- [Remote access](./remote-access.md): connect from another device.
- [Updating providers](./updating.md): keep providers up to date.
