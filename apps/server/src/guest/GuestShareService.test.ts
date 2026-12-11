import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  CommandId,
  GUEST_SHARE_TTL_MS,
  GuestShareId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";

import { resolveAttachmentPathById } from "../attachmentStore.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as PayloadSigner from "../auth/PayloadSigner.ts";
import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as CommandOutputHub from "../orchestration-v2/CommandOutputHub.ts";
import * as EffectOutbox from "../orchestration-v2/EffectOutbox.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ResourceCleanupService from "../orchestration-v2/ResourceCleanupService.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as DocumentText from "../provider/DocumentText.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as AnalyticsService from "../telemetry/AnalyticsService.ts";
import * as GuestShareService from "./GuestShareService.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";

const instanceId = ProviderInstanceId.make("codex");
const adapter = {
  instanceId,
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: () => Effect.die("No provider process needed for guest shares"),
} satisfies ProviderAdapter.ProviderAdapter["Service"];
const layerDatabase = SqlitePersistence.layerMemory;
const layerOrchestration = Layer.mergeAll(
  layerDatabase,
  ProjectionStore.layer.pipe(Layer.provide(layerDatabase)),
  EffectOutbox.layer.pipe(Layer.provide(layerDatabase)),
  ProviderReplayHarness.layerWithRegistry(
    { name: "guest-share-service" },
    ProviderAdapterRegistry.layerFromAdapters([adapter]),
    { databaseLayer: layerDatabase, runEffectWorker: false },
  ),
);

const layerProviders = ProviderRegistry.layerEmpty;
const layerConfig = ServerConfig.layerTest(process.cwd(), { prefix: "t3-guest-share-" });
// The real cleanup also closes terminals, previews and devices; these tests only need the files gone.
const layerCleanup = Layer.effect(
  ResourceCleanupService.ResourceCleanupService,
  Effect.gen(function* () {
    const { attachmentsDir } = yield* ServerConfig.ServerConfig;
    const fileSystem = yield* FileSystem.FileSystem;
    return {
      cleanupScheduledTasks: () => Effect.void,
      cleanupTerminals: () => Effect.void,
      cleanupPreviews: () => Effect.void,
      cleanupDevices: () => Effect.void,
      cleanupAttachments: (attachmentIds) =>
        Effect.forEach(
          attachmentIds,
          (attachmentId) => {
            const path = resolveAttachmentPathById({ attachmentsDir, attachmentId });
            return path === null ? Effect.void : fileSystem.remove(path).pipe(Effect.orDie);
          },
          { discard: true },
        ),
    };
  }),
).pipe(
  Layer.provide(layerConfig),
  Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);
const layerAnalytics = AnalyticsService.layer.pipe(
  Layer.provide(
    ManagedPolicy.layerTest({
      schemaVersion: 1,
      organization: "Test",
      limits: { telemetry: false },
    }),
  ),
  Layer.provide(FetchHttpClient.layer),
);
const layerTest = GuestShareService.layer.pipe(
  Layer.provideMerge(
    CommandOutputHub.layer.pipe(
      Layer.provideMerge(layerOrchestration.pipe(Layer.provide(layerCleanup))),
    ),
  ),
  Layer.provide(layerProviders),
  Layer.provideMerge(ServerSettings.layerTest({ guestSharingEnabled: true })),
  Layer.provide(layerAnalytics),
  Layer.provideMerge(ServerSecretStore.layer),
  Layer.provide(DocumentText.layer),
  Layer.provideMerge(layerConfig),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);
const threadId = ThreadId.make("thread:guest-share-service");

const createThread = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  yield* orchestrator.dispatch({
    type: "thread.create",
    commandId: CommandId.make(`create:${threadId}`),
    threadId,
    projectId: ProjectId.make("project:guest-share-service"),
    title: "Review me",
    modelSelection: { instanceId, model: "gpt-5.1-codex" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    createdBy: "user",
    creationSource: "web",
  });
  return orchestrator;
});

it.effect("creates no guest link without T3 Connect", () =>
  Effect.gen(function* () {
    yield* createThread;
    const guestShares = yield* GuestShareService.GuestShareService;
    const error = yield* Effect.flip(guestShares.create({ threadId }));
    assert.equal(error.reason, "connect_unavailable");
  }).pipe(Effect.scoped, Effect.provide(layerTest)),
);

it.effect("refuses every invite and session for a share opened through T3 Connect", () =>
  Effect.gen(function* () {
    const orchestrator = yield* createThread;
    // A share an upstream install opened on its T3 Connect hostname, with validly signed tokens.
    const shareId = GuestShareId.make("c2hhcmUtb3BlbmVkLWVhcmxpZXI");
    const now = yield* DateTime.now;
    yield* orchestrator.dispatch({
      type: "thread.guest-share.open",
      commandId: CommandId.make("open-guest-share"),
      threadId,
      shareId,
      host: "env.t3.test",
      expiresAt: DateTime.formatIso(DateTime.add(now, { milliseconds: GUEST_SHARE_TTL_MS })),
    });
    const signer = yield* PayloadSigner.make("guest-share-signing-key");
    const signature = yield* signer.sign(`guest-invite:${shareId}`);
    const invite = `${shareId}.${Buffer.from(signature, "base64url").subarray(0, 16).toString("base64url")}`;
    const claims = Buffer.from(JSON.stringify({ kind: "session", threadId, shareId })).toString(
      "base64url",
    );
    const session = `${claims}.${yield* signer.sign(claims)}`;

    const guestShares = yield* GuestShareService.GuestShareService;
    const redeemed = yield* Effect.flip(guestShares.redeem({ credential: invite, name: "Sam" }));
    assert.equal(redeemed.reason, "inactive");
    const checked = yield* Effect.flip(guestShares.check(session));
    assert.equal(checked.reason, "inactive");
  }).pipe(Effect.scoped, Effect.provide(layerTest)),
);
