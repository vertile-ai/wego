// Builds the native addon with cargo and copies it to native/wego_engine.node. Honours CARGO_TARGET_DIR.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const crate = dirname(fileURLToPath(import.meta.url));
const target = resolve(crate, process.env.CARGO_TARGET_DIR ?? "target");
const library = { darwin: "libwego_engine_native.dylib", linux: "libwego_engine_native.so" }[process.platform];
if (!library) throw new Error(`The native engine supports macOS and Linux, not ${process.platform}.`);

execFileSync("cargo", ["build", "--release", "--locked"], { cwd: crate, stdio: "inherit" });
const output = resolve(crate, "../native/wego_engine.node");
mkdirSync(dirname(output), { recursive: true });
// Copy then rename: overwriting a loaded library in place invalidates its code signature on macOS.
copyFileSync(join(target, "release", library), `${output}.tmp`);
renameSync(`${output}.tmp`, output);
console.log(`Built ${output}`);
