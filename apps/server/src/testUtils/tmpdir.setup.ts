// oxlint-disable effecttsgo/node-builtin-import -- vitest runs setup files outside any Effect runtime.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";

// macOS TMPDIR is /var/folders/..., a symlink to /private/var/folders/..., so tests comparing os.tmpdir() paths with realpath'd ones need the resolved form.
process.env.TMPDIR = NodeFS.realpathSync(NodeOS.tmpdir());
