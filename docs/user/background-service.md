# Running Mooring in the background

Run Mooring as a background user service on Linux, macOS, or Windows so your host stays reachable without keeping a terminal open.

## Manage the service

Install the `mooring` CLI first ([The `mooring` command](./install.md#the-mooring-command)), then run these commands on the host machine.
On Mooring the background service cannot be installed because Mooring does not download servers; launch the server over SSH from the desktop app instead.

| Task                                   | Command                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------- |
| Set up access from other devices       | `mooring up`                                                                    |
| Check how other devices reach it       | `mooring status`                                                                |
| Install and start (or repair)          | `mooring service install`                                                       |
| Check status and log path              | `mooring service status`                                                        |
| Restart                                | `mooring service restart`                                                       |
| Stop and remove from startup           | `mooring service uninstall`                                                     |
| Remove service, launcher, and runtimes | `mooring uninstall` (keeps `~/.local/state/mooring/userdata` and `service.env`) |

- Pairing codes are never written to logs; run `mooring pair` or `mooring up` on the host to connect a device.

## Local network access

New services bind to localhost only. Run `mooring up --lan` (sets `T3CODE_LAN=true` in `service.env`) to listen on LAN and Tailscale addresses for direct desktop/mobile connections, or `mooring up --no-lan` to disable it. Anyone on that network can reach the port (gated by pairing). `T3CODE_HOST` overrides `T3CODE_LAN`.

## Configure the service environment

Add `KEY=VALUE` entries to `service.env` in your Mooring home directory (`~/.local/state/mooring/service.env` by default). Values are literal (quote spaces or `#`; no shell expansion) and survive installs.

```dotenv
T3CODE_PORT=3773
T3CODE_HOST=127.0.0.1
```

- `PATH`, `T3CODE_HOME`, `T3_BOOT_SERVICE_UNIT`, and `T3_SERVICE_LAUNCHER_CONTEXT` cannot be overridden here.
- Run `mooring service restart` after editing (and `chmod 600 ~/.local/state/mooring/service.env` if it holds secrets).

## Platform support

- **Linux**: Requires systemd user services with lingering enabled so Mooring starts at boot and survives logout.
- **macOS**: Starts at login, stops at logout. Keep the Mac logged in and awake for unattended access. If agents can't read Desktop/Documents/Downloads, grant Full Disk Access to the `mooring` path in `~/Library/LaunchAgents/io.github.martybegood.mooring.service.plist`. That path stays the same across updates, so the grant carries over; a service installed by an older version moves to it on its next update and needs the grant once more.
- **Windows**: Runs windowless via Task Scheduler (`t3code-<domain>-<user>`) while signed in and auto-restarts on exit. Lock the screen instead of signing out for unattended access.

## Keep the server responsive under memory pressure (Linux)

On Linux, agents run at lower priority than the server, but heavy memory use can still trigger the OOM killer. Run as your normal user:

```sh
mooring service protect
```

It previews system changes, asks for confirmation and `sudo`, and optionally protects Tailscale and SSH too. Run `mooring service restart` for OOM-killer protection to take effect, or `mooring service protect --undo` to remove it.

When the host is in trouble, the sidebar (or a pill at the bottom of the thread
list on mobile) says so: **Low on memory** (this can happen before
memory runs out), **Almost out of disk space** (where Mooring keeps its data and
worktrees), **Machine overloaded** (work waiting for a CPU), or **Disk I/O waits**
(some tasks are waiting for disk reads or writes).
A machine that is merely busy shows nothing. With several machines in trouble,
one notice covers them all. On Linux the warning names the agents using the most
memory or CPU, and you can force stop one there to free the machine for the
rest. Their threads also show a warning icon in the thread list.

You can hide the notice until the problem clears, for an hour, or until tomorrow
(on mobile, swipe the pill away to hide it until the problem clears). Hiding
lasts only on that device, and a different problem always shows. A notice hidden
until the problem clears also shows again if the problem comes back later, or if
no device was connected to that machine for a while. The thread warning icons
stay. A machine running an older Mooring can't tell when a problem clears, so there only the timed choices are
offered and a swipe hides the pill for an hour.

## Troubleshooting

Run `mooring service status` on the host to see the log path and health checks:

| Status                                 | Fix                                                                                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `linger-disabled`                      | Run `sudo loginctl enable-linger "$(id -un)"` (or `ssh -t your-server '...'`), then retry setup as your normal user. Never run Mooring as root. |
| `linger-unavailable`                   | Check `loginctl show-user "$(id -un)" --property=Linger` and verify `systemd-logind`.                                                           |
| `user-manager-unavailable`             | Run `systemctl --user status` in a login session to verify systemd user support.                                                                |
| `service-disabled` / `service-stopped` | Check the log and `systemctl --user status mooring.service`, then run `mooring service install`.                                                |
| `restart-pending`                      | Run `mooring service restart` to switch to the newly installed version.                                                                         |

## Reclaim database space

Mooring automatically prunes old internal history while keeping conversations. Older databases that still hold freed space show a **Reclaim** button in **Settings → Maintenance** when at least 1 GiB is reclaimable (pauses the server/agents during repair).

For manually started servers (or CLI use), stop any hand-started server or desktop app and run:

```sh
mooring doctor          # Interactive repair (auto-stops/restarts a background service)
mooring doctor --dry-run
mooring doctor --fix    # Non-interactive recommended repairs
```

- Needs free disk space of ~2× active data size (in `TMPDIR`/`/var/tmp` and beside the database). Large databases can take over an hour.
- `mooring doctor` optionally offers to remove the legacy pre-0.1.0 `state.sqlite` backup only when all active projects and threads exist in the current database (`--fix` never deletes it automatically).
