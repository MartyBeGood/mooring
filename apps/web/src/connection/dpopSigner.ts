import { DpopProof } from "@t3tools/client-runtime/relay";

import { loadOrCreateProofKey } from "../cloud/dpop";

export const layer = DpopProof.layerSigner({
  keyStore: "indexed-db",
  loadOrCreateKey: loadOrCreateProofKey(),
});
