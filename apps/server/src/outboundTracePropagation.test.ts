import { assert, describe, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import { FetchHttpClient, HttpClient } from "effect/http";

import * as OutboundTracePropagation from "./outboundTracePropagation.ts";

class Probe extends Context.Service<Probe, { readonly send: Effect.Effect<void> }>()(
  "t3/outboundTracePropagation.test/Probe",
) {}

const makeProbe = (recorded: Array<Headers>) =>
  Layer.effect(
    Probe,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return {
        send: client.get("https://example.test/").pipe(Effect.asVoid, Effect.orDie),
      };
    }),
  ).pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(
      Layer.succeed(FetchHttpClient.Fetch, (async (_input: unknown, init?: RequestInit) => {
        recorded.push(new Headers(init?.headers));
        return new Response("ok");
      }) as typeof fetch),
    ),
  );

const sendFromForkedFiber = (layer: Layer.Layer<Probe>) =>
  Effect.gen(function* () {
    const probe = yield* Probe;
    const fiber = yield* Effect.forkChild(probe.send.pipe(Effect.withSpan("outer")));
    yield* Fiber.join(fiber);
  }).pipe(Effect.provide(layer));

describe("outbound trace propagation", () => {
  it.effect("root layer suppresses trace headers for clients built by inner layers", () =>
    Effect.gen(function* () {
      const recorded: Array<Headers> = [];
      yield* sendFromForkedFiber(
        makeProbe(recorded).pipe(Layer.provide(OutboundTracePropagation.layer)),
      );
      assert.lengthOf(recorded, 1);
      assert.isFalse(recorded[0]!.has("traceparent"));
      assert.isFalse(recorded[0]!.has("b3"));
    }),
  );

  it.effect("without the root layer trace headers are sent", () =>
    Effect.gen(function* () {
      const recorded: Array<Headers> = [];
      yield* sendFromForkedFiber(makeProbe(recorded));
      assert.lengthOf(recorded, 1);
      assert.isTrue(recorded[0]!.has("traceparent"));
    }),
  );
});
