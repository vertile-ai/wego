import { assertProbabilityBps, drawUniformInt, rollChance, type ProbabilityBps, type Uint32Source } from "./probability";

export type WildEncounterSceneId =
  | "qingzhu-trial"
  | "xuanhuo-hunting-ground"
  | "yunmen-ferry"
  | "tianque-cloud-terrace";

export type WildSummonRole = "physical" | "magic" | "support" | "control" | "defense";

export interface WildSummonSpecies {
  id: string;
  name: string;
  battleLevel: number;
  role: WildSummonRole;
  innateSkillIds: readonly string[];
  signatureSkillId: string;
  signatureSkillName: string;
  sceneIds: readonly WildEncounterSceneId[];
  isRare: boolean;
  /** Temporarily reuses the generic root node from the existing ashen-kit; to be replaced by a proper model later. */
  modelId: string;
}

export interface WildEncounterScene {
  id: WildEncounterSceneId;
  name: string;
  minimumEnemyCount: number;
  maximumEnemyCount: number;
  experiencePerEnemy: number;
  variantChanceBps: ProbabilityBps;
  rareSummonChanceBps: ProbabilityBps;
  normalSpeciesIds: readonly string[];
  rareSpeciesIds: readonly string[];
}

export interface WildEncounterEnemy {
  id: string;
  speciesId: string;
  name: string;
  battleLevel: number;
  role: WildSummonRole;
  innateSkillIds: readonly string[];
  signatureSkillId: string;
  signatureSkillName: string;
  modelId: string;
  isVariant: boolean;
  isRare: boolean;
}

export type WildEncounterTrace =
  | { type: "EnemyCountRolled"; minimum: number; maximum: number; count: number }
  | { type: "VariantRolled"; probabilityBps: ProbabilityBps; rollBps: number; success: boolean }
  | { type: "RareSummonRolled"; probabilityBps: ProbabilityBps; rollBps: number; success: boolean }
  | { type: "SpeciesSelected"; enemyId: string; speciesId: string; pool: "normal" | "rare"; roll: number };

export interface WildEncounter {
  sceneId: WildEncounterSceneId;
  sceneName: string;
  enemies: WildEncounterEnemy[];
  presentation: { layout: "two-rows"; formation: "none" };
  rewards: { experience: number; gold: 0 };
  trace: WildEncounterTrace[];
}

/**
 * First catalog of original summons. Level bands follow the WEGO growth pace; names, skills,
 * and values belong to this project and reuse no characters, skills, or text from external games.
 */
export const WILD_SUMMON_SPECIES: readonly WildSummonSpecies[] = [
  species("bamboo-sprout-spirit", "青芽灵", 5, "support", ["verdant-pulse"], "verdant-pulse", "青藤回响", ["qingzhu-trial"], "BoneThrall"),
  species("mist-tail-fox", "雾尾狐", 15, "magic", ["mist-orb"], "mist-orb", "雾团术", ["qingzhu-trial"], "CarrionBat"),
  species("dew-shell-turtle", "露甲龟", 25, "defense", ["shell-guard"], "shell-guard", "露壳守势", ["qingzhu-trial"], "StoneGolem"),
  species("moon-petal-owl", "月瓣鸮", 25, "control", ["lunar-glance"], "lunar-glance", "月瞳凝视", ["qingzhu-trial"], "HollowWraith", true),
  species("cinder-mane-hound", "烬鬃犬", 35, "physical", ["ember-pounce"], "ember-pounce", "余烬扑袭", ["xuanhuo-hunting-ground"], "CinderHound"),
  species("slagwing-moth", "熔翅蛾", 45, "magic", ["slag-dust"], "slag-dust", "熔尘散射", ["xuanhuo-hunting-ground"], "CarrionBat"),
  species("redstone-rhino", "赤岩犀", 55, "defense", ["redstone-charge"], "redstone-charge", "赤岩冲阵", ["xuanhuo-hunting-ground"], "StoneGolem"),
  species("firecrest-kite", "焰冠隼", 55, "physical", ["flare-dive"], "flare-dive", "流焰俯冲", ["xuanhuo-hunting-ground"], "HollowWraith", true),
  species("tidefin-otter", "潮鳍獭", 65, "support", ["tide-mend"], "tide-mend", "潮汐疗愈", ["yunmen-ferry"], "GraveSpider"),
  species("reef-song-ray", "礁歌鳐", 75, "control", ["echo-current"], "echo-current", "回声暗流", ["yunmen-ferry"], "HollowWraith"),
  species("brinehorn-qilin", "盐角麟", 75, "physical", ["brine-horn"], "brine-horn", "盐潮穿刺", ["yunmen-ferry"], "CinderHound", true),
  species("cloudback-heron", "云背鹭", 85, "magic", ["cloudfall"], "cloudfall", "云坠", ["tianque-cloud-terrace"], "CarrionBat"),
  species("star-vein-lion", "星脉狮", 85, "physical", ["starbreaker"], "starbreaker", "碎星爪", ["tianque-cloud-terrace"], "CinderHound"),
  species("sky-lantern-jelly", "天灯水母", 95, "support", ["lantern-aegis"], "lantern-aegis", "天灯结界", ["tianque-cloud-terrace"], "HollowWraith"),
  species("aurora-serpent", "极光蛟", 95, "magic", ["aurora-surge"], "aurora-surge", "极光奔涌", ["tianque-cloud-terrace"], "GraveSpider", true),
] as const;

export const WILD_ENCOUNTER_SCENES: readonly WildEncounterScene[] = [
  scene("qingzhu-trial", "青竹试炼场", 12, ["bamboo-sprout-spirit", "mist-tail-fox", "dew-shell-turtle"], ["moon-petal-owl"]),
  scene("xuanhuo-hunting-ground", "玄火猎场", 24, ["cinder-mane-hound", "slagwing-moth", "redstone-rhino"], ["firecrest-kite"]),
  scene("yunmen-ferry", "云门渡", 40, ["tidefin-otter", "reef-song-ray"], ["brinehorn-qilin"]),
  scene("tianque-cloud-terrace", "天阙云台", 64, ["cloudback-heron", "star-vein-lion", "sky-lantern-jelly"], ["aurora-serpent"]),
] as const;

const speciesById = new Map(WILD_SUMMON_SPECIES.map((entry) => [entry.id, entry]));

export function getWildEncounterScene(id: WildEncounterSceneId): WildEncounterScene {
  const scene = WILD_ENCOUNTER_SCENES.find((entry) => entry.id === id);
  if (!scene) {
    throw new Error(`未知的野外遇敌场景 ${id}。`);
  }
  return scene;
}

export function getWildSummonSpecies(id: string): WildSummonSpecies {
  const found = speciesById.get(id);
  if (!found) {
    throw new Error(`未知的野生召唤兽种类 ${id}。`);
  }
  return found;
}

/**
 * Generation depends only on the random source passed in by the caller and returns the full trace.
 * The server can persist the trace together with the battle; the browser only reads the result
 * and cannot choose the enemy count, variants, or rare species itself.
 */
export function createWildEncounter(scene: WildEncounterScene, source: Uint32Source): WildEncounter {
  validateScene(scene);
  const count = scene.minimumEnemyCount + drawUniformInt(
    source,
    scene.maximumEnemyCount - scene.minimumEnemyCount + 1,
  );
  const variant = rollChance(source, scene.variantChanceBps);
  const rare = rollChance(source, scene.rareSummonChanceBps);
  const trace: WildEncounterTrace[] = [
    { type: "EnemyCountRolled", minimum: scene.minimumEnemyCount, maximum: scene.maximumEnemyCount, count },
    { type: "VariantRolled", ...variant },
    { type: "RareSummonRolled", ...rare },
  ];

  const enemies = Array.from({ length: count }, (_, index): WildEncounterEnemy => {
    const isRare = rare.success && index === 0;
    const pool = isRare ? scene.rareSpeciesIds : scene.normalSpeciesIds;
    const roll = drawUniformInt(source, pool.length);
    const selected = getWildSummonSpecies(pool[roll]);
    const enemyId = `wild-${scene.id}-${index + 1}`;
    trace.push({ type: "SpeciesSelected", enemyId, speciesId: selected.id, pool: isRare ? "rare" : "normal", roll });
    return {
      id: enemyId,
      speciesId: selected.id,
      name: selected.name,
      battleLevel: selected.battleLevel,
      role: selected.role,
      innateSkillIds: [...selected.innateSkillIds],
      signatureSkillId: selected.signatureSkillId,
      signatureSkillName: selected.signatureSkillName,
      modelId: selected.modelId,
      isRare,
      // Rare individuals are independent of the variant pool, so no unit carries both rare markers.
      isVariant: variant.success && !isRare && index === (rare.success ? 1 : 0),
    };
  });

  return {
    sceneId: scene.id,
    sceneName: scene.name,
    enemies,
    presentation: { layout: "two-rows", formation: "none" },
    rewards: { experience: count * scene.experiencePerEnemy, gold: 0 },
    trace,
  };
}

function scene(
  id: WildEncounterSceneId,
  name: string,
  experiencePerEnemy: number,
  normalSpeciesIds: readonly string[],
  rareSpeciesIds: readonly string[],
): WildEncounterScene {
  return {
    id,
    name,
    minimumEnemyCount: 5,
    maximumEnemyCount: 10,
    experiencePerEnemy,
    variantChanceBps: 500,
    rareSummonChanceBps: 300,
    normalSpeciesIds,
    rareSpeciesIds,
  };
}

function species(
  id: string,
  name: string,
  battleLevel: number,
  role: WildSummonRole,
  innateSkillIds: readonly string[],
  signatureSkillId: string,
  signatureSkillName: string,
  sceneIds: readonly WildEncounterSceneId[],
  modelId: string,
  isRare = false,
): WildSummonSpecies {
  return { id, name, battleLevel, role, innateSkillIds, signatureSkillId, signatureSkillName, sceneIds, isRare, modelId };
}

function validateScene(scene: WildEncounterScene): void {
  if (!Number.isInteger(scene.minimumEnemyCount) || !Number.isInteger(scene.maximumEnemyCount)
    || scene.minimumEnemyCount < 1 || scene.maximumEnemyCount < scene.minimumEnemyCount) {
    throw new Error("野外遇敌的敌人数量必须是按顺序排列的正整数。");
  }
  if (!Number.isInteger(scene.experiencePerEnemy) || scene.experiencePerEnemy < 0) {
    throw new Error("野外遇敌经验必须是非负整数。");
  }
  assertProbabilityBps(scene.variantChanceBps);
  assertProbabilityBps(scene.rareSummonChanceBps);
  if (scene.normalSpeciesIds.length === 0 || scene.rareSpeciesIds.length === 0) {
    throw new Error("野外遇敌场景需要普通和稀有召唤兽池。");
  }
}
