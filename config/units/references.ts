/**
 * Cross-registry checks for config/units: references that a schema cannot check without importing large rule
 * registries (ability ids and labels, summon skill ids, sect paths, boss scripts, species ids). Schemas must stay
 * importable while rule modules load, so these checks run separately: in `npm run check:config` and tests/config.test.ts.
 * Call this only after every file passed its schema.
 */
import type { AllConfigs } from "../../rules/config-loader";

export type AddProblem = (file: string, path: string, message: string) => void;

/** Returns one line per broken reference, `file: path: message`; empty when everything resolves. */
export function checkConfigReferences(configs: AllConfigs): string[] {
  const problems: string[] = [];
  const add: AddProblem = (file, path, message) => { problems.push(`${file}: ${path}: ${message}`); };
  checkMonsterReferences(configs, add);
  checkOtherFileReferences(configs, add);
  return problems;
}

// ---- squads, boss-scripts, panlong, zhenmo, tower, wild-species ----

import { abilities } from "../../rules/abilities";
import { heroDungeonAbilities } from "../../rules/hero-dungeon-abilities";
import { panlongBossAbilities } from "../../rules/panlong-boss-abilities";
import { starBossAbilities } from "../../rules/star-boss-scripts";
import { zhenmoBossAbilities } from "../../rules/zhenmo-boss-abilities";
import { getSect } from "../../rules/sects";

/** Boss scripts that rules code names directly (rules/star-boss-scripts.ts yijieBossScript, rules/team-plan.ts). */
const CODE_BOSS_SCRIPT_IDS = ["yijie-mo", "yijie-shen"];

function checkMonsterReferences(configs: AllConfigs, add: AddProblem): void {
  const labels = new Set(Object.values({ ...abilities, ...heroDungeonAbilities, ...zhenmoBossAbilities, ...panlongBossAbilities, ...starBossAbilities })
    .map((ability) => ability.label));
  const checkLabels = (file: string, path: string, names: readonly string[]) => names.forEach((label) => {
    if (!labels.has(label)) add(file, `${path}.${label}`, `unknown ability label "${label}"; use the label of an ability in the ability registry (rules/abilities.ts)`);
  });
  const checkSectPath = (file: string, path: string, sectId: string, pathId: string) => {
    if (!getSect(sectId)?.paths.some((entry) => entry.id === pathId)) {
      add(file, path, `sect "${sectId}" has no path "${pathId}"; allowed: ${getSect(sectId)?.paths.map((entry) => entry.id).join(", ")}`);
    }
  };
  const checkSectRole = (file: string, path: string, sectId: string, role: string) => {
    if (!getSect(sectId)?.paths.some((entry) => entry.role === role)) add(file, path, `sect "${sectId}" has no path with role "${role}"`);
  };

  // squads.yaml
  const squads = configs["squads.yaml"], scripts = configs["boss-scripts.yaml"];
  const scriptIds = new Set([...Object.keys(scripts.tiangang).map((name) => `tiangang:${name}`), ...Object.keys(scripts.scripts)]);
  for (const id of CODE_BOSS_SCRIPT_IDS) {
    if (!scriptIds.has(id)) add("boss-scripts.yaml", "scripts", `script "${id}" is required by rules code (Yijie boss) but missing`);
  }
  for (const [role, sectIds] of Object.entries(squads.roleSectCandidates)) {
    sectIds.forEach((sectId, index) => checkSectRole("squads.yaml", `roleSectCandidates.${role}[${index}]`, sectId, role));
  }
  for (const [squadId, seats] of Object.entries(squads.squads)) {
    seats.forEach((seat, index) => {
      const path = `squads.${squadId}[${index}]`;
      seat.sects?.forEach((sectId, at) => seat.roles.forEach((role) => checkSectRole("squads.yaml", `${path}.sects[${at}]`, sectId, role)));
      if (seat.aiProfile?.skillWeights) checkLabels("squads.yaml", `${path}.aiProfile.skillWeights`, Object.keys(seat.aiProfile.skillWeights));
      const script = seat.aiProfile?.bossScript;
      if (script !== undefined && !scriptIds.has(script)) add("squads.yaml", `${path}.aiProfile.bossScript`, `unknown boss script "${script}"; define it in boss-scripts.yaml`);
    });
  }

  // boss-scripts.yaml
  const phaseLists = [...Object.entries(scripts.tiangang).map(([name, phases]) => [`tiangang.${name}`, phases] as const),
    ...Object.entries(scripts.scripts).map(([id, phases]) => [`scripts.${id}`, phases] as const)];
  for (const [path, phases] of phaseLists) {
    phases.forEach((phase, index) => {
      if (phase.abilityId !== undefined) checkAbilityIds(add, "boss-scripts.yaml", `${path}[${index}].abilityId`, [phase.abilityId], false);
    });
  }

  // panlong.yaml
  const panlong = configs["panlong.yaml"];
  for (const [name, mechanic] of Object.entries(panlong.mechanics)) {
    if (mechanic.skillId !== undefined) checkSummonSkillIds(add, "panlong.yaml", `mechanics.${name}.skillId`, [mechanic.skillId], false);
  }
  for (const [boss, table] of Object.entries(panlong.bossSkillTables)) {
    checkAbilityIds(add, "panlong.yaml", `bossSkillTables.${boss}.abilityIds`, table.abilityIds);
    checkLabels("panlong.yaml", `bossSkillTables.${boss}.skillWeights`, Object.keys(table.skillWeights));
  }

  // zhenmo.yaml
  const zhenmo = configs["zhenmo.yaml"];
  for (const [stage, ai] of Object.entries(zhenmo.bossAI)) {
    for (const [key, value] of Object.entries(ai)) {
      if (key.endsWith("AbilityId")) checkAbilityIds(add, "zhenmo.yaml", `bossAI.${stage}.${key}`, [value as string], false);
      if (key === "oddRoundAbility") checkLabels("zhenmo.yaml", `bossAI.${stage}`, [value as string]);
    }
  }
  zhenmo.stages.forEach((stage, index) => {
    const monsters = [[stage.boss, "boss"], ...stage.minions.map((minion, at) => [minion, `minions[${at}]`] as const),
      ...(stage.extraMinion ? [[stage.extraMinion, "extraMinion"] as const] : [])] as const;
    for (const [monster, at] of monsters) {
      const path = `stages[${index}].${at}`;
      if (monster.sect !== null && monster.path !== undefined) checkSectPath("zhenmo.yaml", `${path}.path`, monster.sect, monster.path);
      if (monster.skills) checkLabels("zhenmo.yaml", `${path}.skills`, Object.keys(monster.skills));
    }
  });

  // tower.yaml
  const tower = configs["tower.yaml"];
  const checkPair = (path: string, [sectId, pathId]: readonly [string, string]) => checkSectPath("tower.yaml", path, sectId, pathId);
  tower.tiers.forEach((tier, index) => {
    checkPair(`tiers[${index}].boss`, tier.boss);
    tier.minions.forEach((pair, at) => checkPair(`tiers[${index}].minions[${at}]`, pair));
  });
  tower.lineupVariants.forEach((lineup, index) => {
    checkPair(`lineupVariants[${index}].boss`, lineup.boss);
    lineup.minions.forEach((pair, at) => checkPair(`lineupVariants[${index}].minions[${at}]`, pair));
  });
  tower.labelSects.forEach((entry, index) => checkPair(`labelSects[${index}].seat`, entry.seat));
  tower.summonCurriculum.forEach((step, index) => {
    checkSummonSkillIds(add, "tower.yaml", `summonCurriculum[${index}].skillIds`, step.skillIds);
    checkAbilityIds(add, "tower.yaml", `summonCurriculum[${index}].abilityIds`, step.abilityIds);
  });

  // wild-species.yaml
  const wild = configs["wild-species.yaml"];
  const sections = [["nativeSpecies", wild.nativeSpecies], ["mhxySpecies", wild.mhxySpecies], ["species", wild.species]] as const;
  for (const [section, species] of sections) {
    for (const [id, entry] of Object.entries(species)) {
      if (entry === "nativeSpecies") continue;
      for (const key of ["skillIds", "guaranteedSkillIds", "variantSkillIds"] as const) {
        if (entry[key]) checkSummonSkillIds(add, "wild-species.yaml", `${section}.${id}.${key}`, entry[key]);
      }
    }
  }
  for (const key of ["guaranteedSkillIds", "optionalSkillIds", "variantSkillIds"] as const) {
    checkSummonSkillIds(add, "wild-species.yaml", `celestialGeneral.${key}`, wild.celestialGeneral[key]);
  }
}

// ---- hero-dungeon, summoned-templates, npc, encounters, world-boss, yijie ----

import { isAbilityId } from "../../rules/abilities";
import { MHXY_SUMMON_SKILLS } from "../../rules/mhxy-summon-skills";
import { SUMMON_SKILL_NAMES } from "../../rules/summon-skill-catalog";

/** Any summon skill id the engine defines, including Fantasy Westward Journey skills that are switched off. */
export function isKnownSummonSkillId(id: string): boolean {
  return Object.hasOwn(SUMMON_SKILL_NAMES, id) || Object.hasOwn(MHXY_SUMMON_SKILLS, id);
}

/** `indexed: false` for a single value: the path then names the field itself, not `[0]`. */
function checkAbilityIds(add: AddProblem, file: string, path: string, ids: readonly string[], indexed = true): void {
  ids.forEach((id, index) => {
    if (!isAbilityId(id)) add(file, indexed ? `${path}[${index}]` : path, `unknown ability id "${id}"; use an id from the ability registry (rules/abilities.ts)`);
  });
}

function checkSummonSkillIds(add: AddProblem, file: string, path: string, ids: readonly string[], indexed = true): void {
  ids.forEach((id, index) => {
    if (!isKnownSummonSkillId(id)) add(file, indexed ? `${path}[${index}]` : path, `unknown summon skill id "${id}"; use an id from rules/summon-skill-catalog.ts`);
  });
}

function checkOtherFileReferences(configs: AllConfigs, add: AddProblem): void {
  const dungeon = configs["hero-dungeon.yaml"];
  checkAbilityIds(add, "hero-dungeon.yaml", "policyParams.controller.randomAbilities", dungeon.policyParams.controller.randomAbilities);

  const { oxHead, horseFace } = configs["summoned-templates.yaml"].underworldCompanions;
  checkSummonSkillIds(add, "summoned-templates.yaml", "underworldCompanions.oxHead.skillIds", oxHead.skillIds);
  checkSummonSkillIds(add, "summoned-templates.yaml", "underworldCompanions.horseFace.skillIds", horseFace.skillIds);

  const npc = configs["npc.yaml"];
  checkAbilityIds(add, "npc.yaml", "adversityAbilityId", [npc.adversityAbilityId], false);
  checkAbilityIds(add, "npc.yaml", "supportUnsealAbilityId", [npc.supportUnsealAbilityId], false);

  const boss = configs["world-boss.yaml"], panlong = configs["panlong.yaml"];
  if (boss.panlongFloor > panlong.floorCount) {
    add("world-boss.yaml", "panlongFloor", `floor ${boss.panlongFloor} does not exist; panlong.yaml has ${panlong.floorCount} floors`);
  }
  if (boss.panlongStar > panlong.maxStar) {
    add("world-boss.yaml", "panlongStar", `star ${boss.panlongStar} is above panlong.yaml maxStar ${panlong.maxStar}`);
  }

  configs["yijie.yaml"].petArchetypes.forEach((archetype, index) => {
    checkAbilityIds(add, "yijie.yaml", `petArchetypes[${index}].abilityIds`, archetype.abilityIds);
    checkSummonSkillIds(add, "yijie.yaml", `petArchetypes[${index}].skillIds`, archetype.skillIds);
  });
}
