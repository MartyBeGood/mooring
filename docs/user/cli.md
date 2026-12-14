# CLI reference (`mooring`)

The `mooring` command runs and manages Mooring servers, background services, remote access, threads, workflows, and diagnostics. Run `mooring --help` or `mooring <command> --help` for full flags.

The Mooring desktop app installs `mooring`; see [Install Mooring](./install.md#the-mooring-command).

## Running and connecting

| Command                            | Description                                                                                  |
| ---------------------------------- | -------------------------------------------------------------------------------------------- |
| `mooring [path]` / `mooring start` | Start a foreground server and open the web app (optionally in a project directory).          |
| `mooring serve`                    | Start the server without opening a browser (`--lan`, `--host`, `--port`, `--base-dir`).      |
| `mooring app [path]`               | Open a directory as a project/thread in the running desktop app.                             |
| `mooring up`                       | Interactive setup for LAN access plus the background service (`--lan`, `--no-lan`, `--yes`). |
| `mooring status`                   | Show how other devices can reach this host (`--json`).                                       |
| `mooring pair`                     | Generate a one-time pairing URL / QR code (`--scope <scope>`).                               |

## Background service

| Command                                 | Description                                                                                                                                         |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mooring service`                       | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `mooring install` / `mooring uninstall` | Install or remove the `mooring` launcher and background service (keeps `~/.local/state/mooring/userdata`).                                          |

## Threads, projects, and workflows

| Command            | Description                                                                                                                                                                                                                |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mooring thread`   | Script threads on the host (`start`, `send`, `show`, `configure`, `list`; supports `--wait`, `--json`, `--worktree`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-t3-thread). |
| `mooring project`  | Manage projects on the host (e.g. `mooring project add <path> --track <folder>`).                                                                                                                                          |
| `mooring workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                                     |

## Environments, auth, themes, and policy

| Command               | Description                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mooring environment` | Name this environment on every device (`mooring environment name "Big Box"`, `--reset`), or link peer environments (`link <addr> --pairing-code <code> --access <mode>`, `--from <file>`). |
| `mooring auth`        | Manage pairing codes and sessions (`pairing create`, `session list/revoke/issue`).                                                                                                         |
| `mooring theme`       | Manage server-published themes (`set <id>`, `clear`, `show`). See [Appearance](./appearance.md#environment-themes).                                                                        |
| `mooring policy`      | Validate, inspect, and generate MDM/GPO templates for [managed policies](./managed-policy.md) (`check`, `show`, `settings`, `templates`).                                                  |

## Diagnostics and maintenance

| Command                 | Description                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| `mooring doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`); names a settings file it cannot read. |
| `mooring browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.   |
| `mooring browser open`  | Open a URL in the thread's built-in browser or the default browser; Linux terminals use it as `BROWSER`.   |
| `mooring trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                             |
| `mooring feedback`      | Send or inspect agent feedback reports (`list [--json]`, `--kind`, `--subject`, `--expected`, `--actual`). |
