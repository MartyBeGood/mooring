import * as Layer from "effect/Layer";
import { HttpClient } from "effect/http";

// Effect's client writes `traceparent`/`b3` by default and they would reach third-party hosts.
// At the time of writing (2026-12-14), Effect 4.2.0: clients built by `layerMergedContext` (`FetchHttpClient.layer`, `NodeHttpClient.layerNodeHttp*`) capture the context they are built in, so this one root provision reaches them.
// A client made outside such a layer, or a layer provided per call, runs in the caller's fiber and needs `provideService(TracerPropagationEnabled, false)` at its own site.
export const layer = Layer.succeed(HttpClient.TracerPropagationEnabled, false);
