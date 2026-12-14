# Updating providers

Mooring does not update itself or its servers. Install a newer app build to update; SSH environments reinstall their server from the app on the next connect. Providers update from the app.

## Update providers

Open **Settings → Providers** and click **Update now** on individual providers or **Update all** across connected environments. Running chats keep using their current CLI until they end; new sessions and model catalogs refresh automatically. (Provider update checks in **Settings → Maintenance** must be enabled to fetch model catalog updates.)

Turn on **Automatically update provider CLIs** in **Settings → Providers → Advanced** to install compatible updates per environment when no agent is working or waiting for your approval. A new release is installed once it has been out for a day, and a failed update is retried once a day later (requires provider update checks).

## Continue threads after restarts

**Settings → Maintenance → Continue threads after restarts** is enabled by default. After a restart, crash, or reboot (once Mooring starts again), supported active threads automatically resume—and threads waiting on subagents or monitors are woken and notified that background work stopped.

- Threads waiting for your approval/answer/secret—or archived, snoozed, or settled—are not auto-resumed.
- After 3 consecutive crash recoveries of an unfinished turn, the thread waits for your next message.
- Updating from V1? Read [Threads from older Mooring versions](./thread-migration.md).

## Troubleshooting

- **Version mismatch**: Update whichever side (app or server) the connection notice names.
