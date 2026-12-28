import { describe, expect, it } from "vitest";
import { checkConfigReferences } from "../config/units/references";
import {
  CONFIG_FILE_NAMES, CONFIG_SCHEMAS, readConfigYaml, validateConfigData, type AllConfigs, type ConfigFileName,
} from "../rules/config-loader";

function shippedConfigs(): AllConfigs {
  return Object.fromEntries(CONFIG_FILE_NAMES.map((file) => [file, readConfigYaml(file)])) as AllConfigs;
}

/** Schema problems of one edited file, or reference problems when the schema accepts it. */
function problemsAfter(file: ConfigFileName, edit: (data: any) => void): string[] {
  const configs = shippedConfigs();
  edit(configs[file]);
  const schemaProblems = validateConfigData(file, configs[file]);
  return schemaProblems.length > 0 ? schemaProblems : checkConfigReferences(configs);
}

describe("config/units", () => {
  it("accepts every shipped file and reference", () => {
    const configs = shippedConfigs();
    expect(CONFIG_FILE_NAMES.flatMap((file) => validateConfigData(file, configs[file]))).toEqual([]);
    expect(checkConfigReferences(configs)).toEqual([]);
  });

  const badEdits: [label: string, file: ConfigFileName, edit: (data: any) => void, expected: string][] = [
    ["unknown field", "squads.yaml", (d) => { d.squads["star-squad"][0].colour = "red"; },
      'squads.yaml: squads.star-squad[0].colour: unknown field "colour"; allowed fields: position'],
    ["wrong enum", "zhenmo.yaml", (d) => { d.stages[0].boss.sect = "shaolin"; }, "zhenmo.yaml: stages[0].boss.sect: "],
    ["out-of-range number", "zhenmo.yaml", (d) => { d.frontRow = 9; }, "zhenmo.yaml: frontRow: "],
    ["bad union member field", "boss-scripts.yaml", (d) => { d.scripts["yijie-shen"][1].trigger.hpAtMost = 2; },
      "boss-scripts.yaml: scripts.yijie-shen[1].trigger.hpAtMost: "],
    ["unknown ability id", "zhenmo.yaml", (d) => { d.bossAI.stage1.evenRoundAbilityId = "no_such_move"; },
      'zhenmo.yaml: bossAI.stage1.evenRoundAbilityId: unknown ability id "no_such_move"'],
    ["unknown ability label", "panlong.yaml", (d) => { Object.values<any>(d.bossSkillTables)[0].skillWeights["不存在的技能"] = 10; },
      'unknown ability label "不存在的技能"'],
    ["unknown summon skill id", "wild-species.yaml", (d) => { d.species["sea-turtle"].skillIds[0] = "no-such-skill"; },
      'wild-species.yaml: species.sea-turtle.skillIds[0]: unknown summon skill id "no-such-skill"'],
    ["wrong sect+path pair", "tower.yaml", (d) => { d.labelSects[0].seat = ["wuliang", "silk_bind"]; },
      'tower.yaml: labelSects[0].seat: sect "wuliang" has no path "silk_bind"'],
    ["unknown boss script", "squads.yaml", (d) => { d.squads["star-squad"][0].aiProfile = { bossScript: "nobody" }; },
      'squads.yaml: squads.star-squad[0].aiProfile.bossScript: unknown boss script "nobody"'],
    ["cross-field: repeat without ultimate", "boss-scripts.yaml", (d) => { delete d.scripts["yijie-shen"][1].abilityId; },
      "boss-scripts.yaml: scripts.yijie-shen[1].repeatEvery: repeatEvery only applies to an ultimate"],
    ["cross-field: star above maxStar", "panlong.yaml", (d) => { d.topTierStar = d.maxStar + 1; }, "panlong.yaml: topTierStar: "],
    ["cross-field: celestial general skills", "wild-species.yaml", (d) => { d.celestialGeneral.optionalSkillIds.pop(); },
      "wild-species.yaml: species.celestial-general.skillIds: must equal celestialGeneral"],
  ];

  it.each(badEdits)("rejects %s with a message naming the path", (_label, file, edit, expected) => {
    const problems = problemsAfter(file, edit);
    expect(problems.some((line) => line.includes(expected)), problems.join("\n")).toBe(true);
  });

  it("describes every schema field", () => {
    const missing: string[] = [];
    const described = (schema: any): boolean => Boolean(schema.description)
      || (["optional", "nullable", "default"].includes(schema._zod.def.type) && described(schema._zod.def.innerType));
    const walk = (schema: any, path: string): void => {
      const def = schema._zod.def;
      switch (def.type) {
        case "object":
          for (const [key, field] of Object.entries<any>(def.shape)) {
            if (!described(field)) missing.push(`${path}.${key}`);
            walk(field, `${path}.${key}`);
          }
          break;
        case "optional": case "nullable": case "default": walk(def.innerType, path); break;
        case "array": walk(def.element, `${path}[]`); break;
        case "record": walk(def.valueType, `${path}{}`); break;
        case "tuple": def.items.forEach((item: any, index: number) => walk(item, `${path}[${index}]`)); break;
        case "union": def.options.forEach((option: any, index: number) => walk(option, `${path}|${index}`)); break;
        case "intersection": walk(def.left, path); walk(def.right, path); break;
      }
    };
    for (const [file, schema] of Object.entries(CONFIG_SCHEMAS)) walk(schema, file);
    expect(missing).toEqual([]);
  });
});
