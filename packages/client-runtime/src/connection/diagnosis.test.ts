import { describe, expect, it } from "@effect/vitest";

import { presentConnectionDiagnosis } from "./diagnosis.ts";
import {
  AVAILABLE_CONNECTION_STATE,
  ConnectionBlockedError,
  type SupervisorConnectionState,
} from "./model.ts";

describe("presentConnectionDiagnosis", () => {
  it("places a host refusal after this device on a direct route", () => {
    const state: SupervisorConnectionState = {
      ...AVAILABLE_CONNECTION_STATE,
      desired: true,
      network: "online",
      phase: "blocked",
      attempt: 1,
      lastFailure: new ConnectionBlockedError({
        reason: "authentication",
        detail: "The environment credential is invalid.",
        hop: "server",
      }),
    };
    const diagnosis = presentConnectionDiagnosis({ hostLabel: "Mac mini", state });
    expect(diagnosis?.headline).toBe("T3 Code on Mac mini did not accept this device");
    expect(diagnosis?.hops.map((hop) => `${hop.hop}:${hop.result}`)).toEqual([
      "device:ok",
      "server:failed",
    ]);
  });
});
