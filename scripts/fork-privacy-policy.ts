export const DENIED_PACKAGES: ReadonlyArray<string> = [
  "@clerk/*",
  "posthog*",
  "@posthog/*",
  "@sentry/*",
  "electron-updater",
  "@opentelemetry/exporter-*",
  "@opentelemetry/sdk-node",
  "bugsnag*",
  "@bugsnag/*",
  "amplitude*",
  "@amplitude/*",
  "@segment/*",
  "analytics-node",
  "@datadog/*",
  "datadog*",
  "dd-trace",
];

export const DENIED_ARTIFACT_PATTERNS: ReadonlyArray<string> = [
  "t3.codes",
  "posthog",
  "clerk.",
  "sentry.io",
  "/v1/traces",
  "pingdotgg/t3code/releases/download",
  "T3CODE_RELEASE_BASE_URL",
];

export const ARTIFACT_EXCEPTIONS: ReadonlyArray<{
  readonly text: string;
  readonly reason: string;
}> = [
  {
    text: "/api/observability/v1/traces",
    reason:
      "local browser trace collector on the server's own origin; FORK.md fork: remove telemetry",
  },
  {
    text: "https://t3.codes/schema/t3.json",
    reason:
      "t3.json $schema URL written into user repos; not fetched by Mooring (Phase 8 rebrands it)",
  },
  {
    text: "See https://t3.codes for documentation",
    reason:
      "t3.json description written into user repos; not fetched by Mooring (Phase 8 rebrands it)",
  },
  {
    text: "https://t3.codes/privacy-policy",
    reason: "Settings > Legal link the user clicks (Phase 8 rebrands it)",
  },
  {
    text: "https://t3.codes/download",
    reason: "boot error page link the user clicks (Phase 8 rebrands it)",
  },
  {
    text: "https://t3.codes/install.sh",
    reason: "install hint printed by the CLI (Phase 8 rebrands it)",
  },
  {
    text: "https://t3.codes/install.ps1",
    reason: "install hint printed by the CLI (Phase 8 rebrands it)",
  },
  {
    text: "noreply@t3.codes",
    reason: "git author email of stack-rebase commits; no network (Phase 8 rebrands it)",
  },
  {
    text: "[T3 Code](https://t3.codes)",
    reason: "README text in managed project folders (Phase 8 rebrands it)",
  },
  {
    text: "snap-shot@t3.codes",
    reason:
      "GNOME Shell extension UUID, Linux only, an identifier not a host (Phase 8 rebrands it)",
  },
  {
    text: '<url type="homepage">https://t3.codes</url>',
    reason: "Linux AppStream metadata packed into the asar, inert on macOS (Phase 8 rebrands it)",
  },
  {
    text: '"homepage": "https://t3.codes"',
    reason: "staged package.json homepage, electron-builder metadata, inert (Phase 8 rebrands it)",
  },
  {
    text: '"plain.com","posthog.com"',
    reason:
      "Cursor SDK's MCP network-controls known-hosts list, vendor data, not a call; recheck on SDK upgrades",
  },
  {
    text: '"sentry.dev","sentry.io"',
    reason:
      "Cursor SDK's MCP network-controls known-hosts list, vendor data, not a call; recheck on SDK upgrades",
  },
];

export const EGRESS_ALLOWLIST: ReadonlyArray<string> = [
  "raw.githubusercontent.com",
  "api.github.com",
  "registry.npmjs.org",
  "releases.openai.com",
  "downloads.claude.ai",
  "releases.fx.sh",
  "api.meta.ai",
  "antigravity-cli-auto-updater-974169037036.us-central1.run.app",
  "github.com",
  "release-assets.githubusercontent.com",
  "objects.githubusercontent.com",
  "cdn.agentclientprotocol.com",
  "openrouter.ai",
  "www.google.com",
  "*.gstatic.com",
  "github.githubassets.com",
  "avatars.githubusercontent.com",
  "open-vsx.org",
  "huggingface.co",
  "*.huggingface.co",
  "*.hf.co",
  "storage.googleapis.com",
  "api.cursor.com",
];

// Matched against names the judge splits into `_`-separated lowercase words (`deviceId` -> `device_id`).
export const ID_LIKE_HEADER =
  /^(cookie|authorization|proxy-authorization|traceparent|tracestate|b3)$|^x-b3-|(^|[-_])(id|uuid|uid|cid|device|install|session|anon|anonymous|distinct|machine)([-_]|$)/;

export const ID_LIKE_QUERY_PARAM =
  /(^|[-_])(id|uuid|uid|cid|device|install|session|anon|anonymous|distinct|machine)([-_]|$)/;

export const ID_LIKE_VALUE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32,}/i;
