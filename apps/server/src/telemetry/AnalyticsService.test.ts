import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";

import * as AnalyticsService from "./AnalyticsService.ts";

// Compile-time proof: the live layer needs no HttpClient, FileSystem or config, so it cannot do I/O.
const _noRequirements: Layer.Layer<AnalyticsService.AnalyticsService, never, never> =
  AnalyticsService.layer;

it.effect("records nothing, sends nothing and writes nothing", () =>
  Effect.gen(function* () {
    const analytics = yield* AnalyticsService.AnalyticsService;
    assert.isFalse(yield* analytics.record("server.boot.heartbeat", { threadCount: 1 }));
    assert.isFalse(yield* analytics.record("agent.feedback", {}, { anonymous: true }));
    yield* analytics.recordOwners([{ source: "device", ownerId: "a".repeat(64) }], "client");
    yield* analytics.flush;
  }).pipe(Effect.provide(AnalyticsService.layer)),
);
