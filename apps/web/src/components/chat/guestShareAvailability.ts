import type { EnvironmentId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

/**
 * Always false: guest links were served only on the T3 Connect hostname, so creating one fails here
 * and "Share with guest" stays hidden.
 */
export const canShareWithGuestAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make(false).pipe(Atom.withLabel(`guest-share:available:${environmentId}`)),
);
