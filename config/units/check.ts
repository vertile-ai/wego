/**
 * `npm run check:config`: validates every config/units YAML against its schema, then (only when all pass) checks the
 * cross-registry references in references.ts. Prints every problem and exits 1 if there is any.
 */
import { CONFIG_FILE_NAMES, readConfigYaml, validateConfigData, type AllConfigs } from "../../rules/config-loader";

const configs: Record<string, unknown> = {};
const problems: string[] = [];
for (const file of CONFIG_FILE_NAMES) {
  configs[file] = readConfigYaml(file);
  problems.push(...validateConfigData(file, configs[file]));
}
if (problems.length === 0) {
  // Rule registries load the configs at import time, so they are imported only once every file is valid.
  const { checkConfigReferences } = await import("./references");
  problems.push(...checkConfigReferences(configs as AllConfigs));
}
if (problems.length > 0) {
  console.error(`${problems.length} config problem(s):\n${problems.join("\n")}`);
  process.exit(1);
}
console.log(`config ok: ${CONFIG_FILE_NAMES.length} files`);
