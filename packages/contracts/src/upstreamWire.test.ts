// What an upstream T3 Code v0.1.15 server sends, which SSH remotes still run until Phase 4 of the fork.
// Each fixture is copied from that server's code (`git show v0.1.15:apps/server/src/ws.ts` and the files named below), not invented.
// Phase 4 deletes this file together with the inert members it pins.
import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { AuthAccessStreamEvent, AuthSessionState } from "./auth.ts";
import { ExecutionEnvironmentDescriptor } from "./environment.ts";
import { ManagedPolicyDocument } from "./managedPolicy.ts";
import { ScheduledTaskSchedule, ScheduledTaskWebhookDeliveryOutcome } from "./scheduledTask.ts";
import { ServerConfigStreamEvent } from "./server.ts";

// The RPC and HTTP clients decode JSON, so dates arrive as strings.
const fromWire = <S extends Schema.Top>(schema: S) =>
  Schema.decodeUnknownSync(Schema.toCodecJson(schema) as never) as (value: unknown) => S["Type"];

// `ServerEnvironment.ts` getDescriptor: runtime fields from `cloud/alwaysOn.ts` and the publishing opt-in.
const upstreamDescriptor = {
  environmentId: "env-upstream",
  label: "build-box",
  platform: { os: "linux", arch: "x64" },
  serverVersion: "0.1.15",
  orchestrationProtocolVersion: 1,
  alwaysOn: true,
  capabilities: {
    repositoryIdentity: true,
    connectionProbe: true,
    accessTokenRenewal: true,
    otlpEndpointCheck: true,
    mcpApprovalCodes: true,
    mcpHostedApproval: true,
    agentActivityPublishing: true,
    // The update keys of every host kind: desktop-managed, boot service and a manual npm install.
    npmReleaseLookup: true,
    serverSelfUpdate: "desktop-managed",
    serverInstallation: { kind: "npm-global", prefix: "/usr/local" },
    serverSelfUpdateProgress: true,
    serverUpdateStaging: true,
    desktopAppUpdate: true,
    desktopAppChannelSwitch: true,
    serverUpdateThreadContinuation: true,
  },
};

const client = { label: "Phone", deviceType: "mobile", os: "iOS" };

// `ws.ts` loadAuthAccessSnapshot: pairing links, client sessions and `listConnectDevices()`.
const upstreamClientSession = {
  sessionId: "session-1",
  subject: "owner",
  scopes: ["orchestration:read", "orchestration:operate", "relay:read", "relay:write"],
  permissions: ["orchestration:read", "orchestration:operate", "relay:read", "relay:write"],
  method: "dpop-access-token",
  client,
  issuedAt: "2026-12-01T10:00:00.000Z",
  expiresAt: "2026-12-31T10:00:00.000Z",
  lastConnectedAt: null,
  connected: true,
  current: false,
};

describe("upstream v0.1.15 wire", () => {
  it("decodes a server-config snapshot carrying Connect fields", () => {
    const event = fromWire(ServerConfigStreamEvent)({
      version: 1,
      type: "snapshot",
      config: {
        environment: upstreamDescriptor,
        auth: {
          policy: "remote-reachable",
          bootstrapMethods: ["one-time-token"],
          sessionMethods: ["browser-session-cookie", "bearer-access-token", "dpop-access-token"],
          sessionCookieName: "t3_session",
          serverUpdateScope: "environment:maintain",
        },
        cwd: "/home/dev",
        keybindingsConfigPath: "/home/dev/.t3/keybindings.json",
        keybindings: [],
        issues: [],
        providers: [],
        availableEditors: [],
        observability: {
          logsDirectoryPath: "/home/dev/.t3/logs",
          localTracingEnabled: true,
          browserTraceUpload: { gzip: true, sampleRoutineSpans: true },
          otlpTracesEnabled: false,
          otlpMetricsEnabled: false,
          otlpLogsEnabled: false,
          relayTracingAllowed: true,
        },
        settings: { requireConnectDeviceApproval: true },
        // `policy/ManagedPolicy.ts` summarizeLimits reports `connect: false` when Connect is denied.
        managedPolicy: {
          organization: "Example Corp",
          lockedSettings: ["requireConnectDeviceApproval"],
          limits: { clients: ["desktop"], connect: false },
        },
      },
    });
    expect(event.type).toBe("snapshot");
  });

  it("decodes the auth-access snapshots, including the one sent on connectDevicesChanged", () => {
    const decodeEvent = fromWire(AuthAccessStreamEvent);
    const initial = decodeEvent({
      version: 1,
      revision: 1,
      type: "snapshot",
      payload: { pairingLinks: [], clientSessions: [upstreamClientSession], connectDevices: [] },
    });
    expect(initial.type).toBe("snapshot");

    // `connectDevicesChanged` never goes out as its own event: ws.ts reloads and sends a snapshot.
    const changed = decodeEvent({
      version: 1,
      revision: 2,
      type: "snapshot",
      payload: {
        pairingLinks: [
          {
            id: "link-1",
            scopes: ["orchestration:read", "relay:read"],
            permissions: ["orchestration:read", "relay:read", "relay:configure"],
            subject: "connect-device",
            createdAt: "2026-12-01T10:00:00.000Z",
            expiresAt: "2026-12-01T10:05:00.000Z",
            connectDeviceRequest: { verificationCode: "AB12-CD34", client },
          },
        ],
        clientSessions: [upstreamClientSession],
        connectDevices: [
          {
            proofKeyThumbprint: "thumbprint-1",
            verificationCode: "AB12-CD34",
            client,
            approvedAt: "2026-12-01T10:01:00.000Z",
          },
        ],
      },
    });
    expect(changed.type).toBe("snapshot");
  });

  it("decodes an auth session whose scopes include the relay scopes", () => {
    const session = fromWire(AuthSessionState)({
      authenticated: true,
      auth: {
        policy: "remote-reachable",
        bootstrapMethods: ["one-time-token"],
        sessionMethods: ["dpop-access-token"],
        sessionCookieName: "t3_session",
      },
      scopes: ["orchestration:read", "relay:read", "relay:write"],
      permissions: ["orchestration:read", "relay:read", "relay:write", "relay:configure"],
      sessionMethod: "dpop-access-token",
      sessionId: "session-1",
      expiresAt: "2026-12-31T10:00:00.000Z",
    });
    expect(session.scopes).toContain("relay:read");
  });

  it("decodes an environment descriptor with agentActivityPublishing, alwaysOn and update capabilities", () => {
    const descriptor = fromWire(ExecutionEnvironmentDescriptor)(upstreamDescriptor);
    expect(descriptor.environmentId).toBe("env-upstream");
    expect("serverSelfUpdate" in descriptor.capabilities).toBe(false);
    expect("desktopAppUpdate" in descriptor.capabilities).toBe(false);
  });

  it("decodes a webhook schedule with maxDeliveryAgeMinutes and the expired delivery outcome", () => {
    const schedule = fromWire(ScheduledTaskSchedule)({
      type: "webhook",
      signature: null,
      maxDeliveryAgeMinutes: 30,
    });
    expect(schedule.type).toBe("webhook");
    expect(fromWire(ScheduledTaskWebhookDeliveryOutcome)("expired")).toBe("expired");
  });
});

const decodePolicyFile = Schema.decodeUnknownSync(ManagedPolicyDocument, {
  onExcessProperty: "error",
});

// Not wire: files an upstream install leaves on this machine, which Mooring still reads.
describe("upstream v0.1.15 files", () => {
  it("decodes a policy file that sets limits.connect, with excess keys refused", () => {
    const file: unknown = JSON.parse(
      '{"schemaVersion":1,"organization":"Example Corp","limits":{"connect":false}}',
    );
    const policy = decodePolicyFile(file);
    expect(policy.organization).toBe("Example Corp");
  });

  // Settings decoding ignores unknown keys; apps/server/src/policy/ManagedPolicy.test.ts pins a policy that locks `requireConnectDeviceApproval`.
});
