#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Argument, Command } from "effect/cli";

import { checkDeps } from "./fork-check-deps.ts";
import { runEgressTest } from "./fork-egress-test.ts";
import { scanArtifacts } from "./fork-scan-artifacts.ts";

export class ForkVerifyError extends Schema.TaggedError<ForkVerifyError>()("ForkVerifyError", {
  failed: Schema.Array(Schema.String),
}) {
  override get message(): string {
    return `fork-verify failed: ${this.failed.join(", ")}.`;
  }
}

// Defects are caught too, so one guard's crash still lets the others run.
const passed = <E, R>(name: string, effect: Effect.Effect<void, E, R>) =>
  effect.pipe(
    Effect.as(true),
    Effect.catchCause((cause) =>
      Console.error(`${name}: ${Cause.pretty(cause)}`).pipe(Effect.as(false)),
    ),
  );

const command = Command.make(
  "fork-verify",
  {
    artifacts: Argument.Path("artifact", { mustExist: true }).pipe(
      Argument.withDescription("A .app, directory, .asar or .tar.gz to scan."),
      Argument.atLeast(1),
    ),
  },
  Effect.fn("forkVerify")(function* ({ artifacts }) {
    const failed: Array<string> = [];
    if (!(yield* passed("dependency check", checkDeps()))) failed.push("dependency check");
    if (!(yield* passed("artifact scan", scanArtifacts(artifacts)))) failed.push("artifact scan");
    if ((yield* HostProcess.Platform) === "linux") {
      if (!(yield* passed("egress test", runEgressTest()))) failed.push("egress test");
    } else {
      yield* Console.log("egress test: skipped (Linux only; runs in the fork-verify workflow)");
    }
    if (failed.length > 0) {
      return yield* new ForkVerifyError({ failed });
    }
    yield* Console.log("fork-verify: OK");
  }),
).pipe(
  Command.withDescription(
    "Run the dependency denylist, the artifact string scan and (on Linux) the egress test.",
  ),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
