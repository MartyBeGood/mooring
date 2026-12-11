import { EnvironmentId } from "@t3tools/contracts";
import { SshConnectionProfile, SshConnectionTarget } from "@t3tools/client-runtime/connection";
import * as DateTime from "effect/DateTime";
import { Option } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { ConnectionsSettings } from "./ConnectionsSettings";

const sshId = EnvironmentId.make("ssh-box");
const ssh = {
  environmentId: sshId,
  label: "Build box",
  displayUrl: "ssh://build-box",
  pinned: false,
  entry: {
    target: new SshConnectionTarget({
      environmentId: sshId,
      label: "Build box",
      connectionId: "ssh-1",
    }),
    profile: Option.some(
      new SshConnectionProfile({
        connectionId: "ssh-1",
        environmentId: sshId,
        label: "Build box",
        target: { alias: "build-box", username: null, hostname: "build-box", port: null },
      }),
    ),
    enabled: true,
  },
  connection: { phase: "connected", error: null, traceId: null },
  refusedRouteIds: [],
  serverConfig: null,
};

// Servers that know T3 Connect still send its device list with the access snapshot.
const accessSnapshot = {
  type: "snapshot",
  payload: {
    pairingLinks: [],
    clientSessions: [],
    connectDevices: [
      {
        proofKeyThumbprint: "thumbprint",
        verificationCode: "ABCD",
        approvedAt: DateTime.makeUnsafe("2026-12-01T12:00:00.000Z"),
      },
    ],
  },
};

vi.mock("../chat/GlobalVoiceInputIndicator", () => ({ GlobalVoiceInputIndicator: () => null }));
vi.mock("./LoadBalancingSettings", () => ({ LoadBalancingSettings: () => null }));
vi.mock("./PullRequestRoutingSettings", () => ({ PullRequestRoutingSettings: () => null }));
vi.mock("./SessionPermissions", () => ({ SessionPermissions: () => null }));
vi.mock("~/hooks/useMediaQuery", () => ({ useMediaQuery: () => false }));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({
    isReady: true,
    networkStatus: "online",
    environments: [ssh],
    presentationById: new Map(),
  })) as never,
  usePrimaryEnvironment: (() => null) as never,
  usePrimaryEnvironmentId: (() => null) as never,
  useEnvironment: ((environmentId: EnvironmentId | null) =>
    environmentId === sshId ? ssh : null) as never,
}));
vi.mock(import("~/state/peerLinks"), async (original) => ({
  ...(await original()),
  usePeerLinkHosts: (() => []) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: (() => true) as never,
  readEnvironmentScope: (() => true) as never,
  useEnvironmentSessionState: (() => ({ data: null })) as never,
}));
vi.mock(import("~/state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((atom: unknown) => ({
    data: atom === null ? null : accessSnapshot,
    error: null,
    isPending: false,
  })) as never,
}));

describe("ConnectionsSettings", () => {
  it("lists saved and SSH environments without any Connect row", async () => {
    await using environments = await render(<ConnectionsSettings view="environments" />);
    await expect.element(environments.getByText("Build box")).toBeVisible();
    expect(environments.container.textContent).not.toMatch(/T3 Connect/);

    await using access = await render(<ConnectionsSettings view="access" />);
    await expect.element(access.getByText("Authorized clients")).toBeVisible();
    expect(access.container.textContent).not.toMatch(/T3 Connect/);
  });
});
