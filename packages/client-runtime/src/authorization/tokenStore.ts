import { EnvironmentId, TrimmedNonEmptyString } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

/** An upstream T3 Connect token. Only the saved catalog's schema still names it. */
export class RemoteDpopAccessToken extends Schema.Class<RemoteDpopAccessToken>(
  "@t3tools/client-runtime/authorization/RemoteDpopAccessToken",
)({
  environmentId: EnvironmentId,
  accountId: Schema.optionalKey(Schema.String),
  label: Schema.String,
  endpoint: Schema.Struct({
    httpBaseUrl: TrimmedNonEmptyString,
    wsBaseUrl: TrimmedNonEmptyString,
    providerKind: Schema.Literals(["manual", "cloudflare_tunnel", "t3_relay"]),
  }),
  accessToken: Schema.String,
  expiresAtEpochMs: Schema.Number,
  dpopThumbprint: Schema.String,
}) {}
