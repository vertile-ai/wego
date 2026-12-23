import { treasureById, type TreasureLoadout } from "./treasures";
import { starTalentSupportRulesFor } from "./star-talent-support";
import { nativeStarTalentDefinition } from "./star-talents";
import { specialMoves, starMoveIdsFor } from "./native-moves";
import { applySummonFormation } from "./team-modifiers";
import { HeroUnit, SummonUnit } from "./unit";
import { equipmentPassiveEntries } from "./equipment-passives";
import { heroStatsForRoleAtLevel, systemHeroStatsForRoleAtLevel, withPhysicalAttack } from "./build";
import { getComposition, getCompositionPath, type CompositionId, type CompositionMember, type CompositionSlot } from "./compositions";
import { applyPersistentSetBonus, getSetAbilityId } from "./sets";
import { characterAbilityIdFor } from "./character-skills";
import { nativeTraitEffects } from "./native-character-traits";
import { getAbility } from "./abilities";
import { isSoulFormulaAbilityId } from "./soul-formulas";
import { SUMMON_SKILL, summonSkillValue, summonEntryStatuses } from "./summon-skills";
import { BASIS_POINTS } from "./rules";
import type { RandomSource } from "./resolve-round";
import type { AbilityId, BaseStats, BattleState, BattleTime, CharacterId, CultivationLevels, HeroUnitState, NascentSpiritPosition, NascentSpiritSlot, NascentSpiritUnitState, RoundOrder, RoundOrders, SetLoadout, SummonTrait, SummonUnitState, UnitSkill, UnitState } from "./types";
import { createCombatConsumableSlots, type InventorySlot } from "./inventory";
import { applyTransformationSkillStats } from "./transformation-cards";
import { PARTY_SLOTS } from "./world/roster";
import { encodeSummonRuneEffects, type SummonRuneEffects } from "./summon-runes";
import { hasLearnedSectSkill } from "./skill-level";
import { nascentSpiritUnitId } from "./nascent-spirit-battle";

/** Presentation data for a fielded player summon, provided per slot by the server summon inventory. */
export interface ScenarioSummonLoadout {
  blessingUpgrades?: string[];
  starBattle?: SummonUnitState["starBattle"];
  speciesId?: string;
  attributePoints?: UnitState["attributePoints"];
  id?: string;
  label: string;
  modelId: string;
  /** Native color ids dyed with Linglong flowers; display only. */
  nativeDyeColors?: number[];
  /** Accessory tier: 0 none, 1 normal, 2 special; display only. Player summons always carry it, monsters do not. */
  adornment?: 0 | 1 | 2;
  level: number;
  /** Server battle input computed by the summon panel formula. */
  combatStats?: Partial<BaseStats & { hp: number }>;
  /** Battle effects computed from the summon's six-slot rune snapshot. */
  summonRuneEffects?: SummonRuneEffects;
  beastTaming?: import("./beast-taming").BeastTamingBattleState;
  /** Snapshot of the summon's battle commands. */
  abilityIds?: AbilityId[];
  /** Read-only snapshot of the current skill book combination in the inventory. */
  skillIds?: string[];
  /** Resolver skills mapped from implemented skill books. */
  skills?: UnitSkill[];
  traits?: SummonTrait[];
  /** Summon control (summon-side cultivation); the cap comes from the owner's matching cultivation and is already clamped by the inventory. */
  cultivation?: CultivationLevels;
  /** Party slot; the character in the same slot is its owner, and the summon's chance rolls read the owner's luck. */
  partyIndex?: number;
}

/** Battle entry snapshot of the account-level nascent spirit; carries no summon-only fields. */
export interface ScenarioNascentSpiritLoadout {
  id: string;
  label: string;
  modelId: string;
  level: number;
  combatStats: BaseStats;
  abilityIds: AbilityId[];
  sectId?: string;
  skillLevel?: number;
  slot: NascentSpiritSlot;
  position: NascentSpiritPosition;
  revivable?: boolean;
  quality?: NascentSpiritUnitState["quality"];
  /** Nascent spirit traits unlocked by quality, resolved in battle as summon passives. */
  skillIds?: string[];
  beastTaming?: import("./beast-taming").BeastTamingBattleState;
  /** Read when sect passives convert strength or magic points into chances. */
  attributePoints?: ScenarioSummonLoadout["attributePoints"];
}

/**
 * Entry snapshot of one fielded player character. The panel is computed outside battle by the character inventory
 * (bare panel + points + equipment); this only carries it over. Battle code has no entry point to recompute the panel,
 * so a character's base attributes cannot change mid-battle.
 */
export interface ScenarioHeroLoadout {
  realm?: import("./world/experience-curve").PlayerRealm;
  lingjueCompleted?: boolean;
  treasures?: TreasureLoadout;
  treasure?: string;
  jadeFan?: boolean;
  starTalentPageId?: number;
  starTalentIds?: number[];
  /** Native attribute of block 10 at resonance level 5/8; not the same as the learnable level-130 awakening node. */
  starTalentResonanceEffectId?: number;
  starTalentResonanceLevel?: number;
  weaponPhysicalAttack?: number;
  setLoadout?: SetLoadout;
  attributePoints?: UnitState["attributePoints"];
  spirit?: import("./spirits").SpiritLoadout;
  runeDestinyId?: string;
  /** Two picks from this sect's Yuhun formulas; battle entry only copies this choice. */
  soulFormulaIds?: string[];
  slot: CompositionSlot;
  /** Friendship with characters in the other fielded slots of the same party; omitted for those never fought alongside. */
  friendships?: Partial<Record<CompositionSlot, number>>;
  label: string;
  sectId: string;
  pathId: string;
  level: number;
  /** Levels of the account's seven main skills; defaults to level + 10. */
  sectSkillLevels?: number[];
  /** Battle panel computed outside battle, including the six equipped pieces. */
  combatStats: BaseStats;
  /** Starting rage from weapon enchantment; copied only on entry. */
  initialRage?: number;
  transformationBaseStats?: BaseStats;
  transformationBaseModelId?: string;
  /** Divine power IDs from equipment; go into the unit snapshot as is. */
  equipmentPassiveIds?: string[];
  /** Divine skill IDs from equipment; merged into the unit's available commands. */
  equipmentRageAbilityIds?: string[];
  /** Optional temporary card appearance and bonuses for the lead character. */
  modelId?: string;
  /** Native character three-color ids; not applied when a transformation card uses a summon model. */
  nativeDyeColors?: number[];
  /** Native weapon presentation appearance; separate from the character model identity and not part of battle values. */
  nativeWeaponAppearanceId?: string;
  wearingJinyi?: boolean;
  /** Separate native color id of the default native weapon; not applied when a transformation card uses a summon model. */
  nativeWeaponDyeColorId?: number;
  statModifiers?: Partial<BaseStats>;
  /** One summon skill a transformation card always brings; the character uses the same skill resolution. */
  skillIds?: string[];
  /** The character's four cultivation levels; defaults to all 0. */
  cultivation?: CultivationLevels;
  /** Character bound at recruitment; brings character skills. */
  characterId?: CharacterId;
  /** Trait tier of this character identity; defaults to tier 1. */
  characterTier?: number;
  /** Damage modifiers from formation and leader traits; written by the server from this battle's formation and leader. */
  teamModifiers?: import("./types").TeamModifiers;
  /** Snapshot of medicines copied into this hero's quick bar when a real account creates the battle. */
  combatItemSlots?: Array<InventorySlot | null>;
  /** Original bag slot for each `combatItemSlots` entry; used only for end-of-battle settlement. */
  combatItemSourceIndices?: number[];
}

export interface FiveVFiveScenarioOptions {
  playerSummons?: ScenarioSummonLoadout[];
  playerNascentSpirits?: ScenarioNascentSpiritLoadout[];
  /** Fielded player characters; override preset lineup members by slot. */
  playerHeroes?: ScenarioHeroLoadout[];
  /** Level of the enemy preset team; when absent, keeps the hardcoded full-level template. */
  opponentLevel?: number;
  battleTime?: BattleTime;
  /** Set snapshots copied to the given heroes on battle entry. */
  setLoadouts?: Record<string, SetLoadout>;
  /** Account battles must not copy demo medicines to filler heroes, even if temporarily without real heroes. */
  accountBacked?: boolean;
}

/** Heroes bind to qinglan-modular-kit NPC root nodes by role; enemy heroes and summons use ashen-kit root nodes. */
const PLAYER_HERO_MODELS: Record<string, string> = {
  seal: "npc-shrine-attendant",
  support: "npc-scholar",
  "physical-a": "npc-guard",
  "physical-b": "npc-customs-guard",
  magic: "npc-map-apprentice",
};
const ENEMY_HERO_MODELS = ["1040", "2014", "2010", "2011", "BoneThrall"];
const ENEMY_SUMMON_MODELS = ["EmeraldShadowNaga", "PlumeGaleSpirit", "EmeraldShadowNaga", "PrimordialDragon", "EmeraldShadowNaga"];
const DEFAULT_PLAYER_SUMMON_MODELS = ["EmeraldShadowNaga", "PlumeGaleSpirit", "EmeraldShadowNaga", "PlumeGaleSpirit", "EmeraldShadowNaga"];

export interface FiveVFiveScenario {
  compositionId: CompositionId;
  enemyCompositionId: CompositionId;
  initialState: BattleState;
  /** Neither PVE nor PVP has a round limit. */
  maximumRounds: number | null;
  ordersForRound: (state: BattleState) => RoundOrders;
}

export function createFiveVFiveScenario(
  compositionId: CompositionId,
  mode: BattleState["mode"],
  options: FiveVFiveScenarioOptions = {},
): FiveVFiveScenario {
  const enemyCompositionId = compositionId === "balanced" ? "physical_pressure" : "balanced";
  return {
    compositionId,
    enemyCompositionId,
    initialState: {
      mode,
      ...(mode === "pve" ? { ordinaryPvePlayerSide: "ours" } : {}),
      round: 1,
      ...(options.battleTime ? { time: options.battleTime } : {}),
      units: buildInitialUnits(
        mode,
        compositionId,
        enemyCompositionId,
        options.playerSummons ?? [],
        options.playerNascentSpirits ?? [],
        options.setLoadouts ?? {},
        options.playerHeroes ?? [],
        options.opponentLevel,
        options.accountBacked ?? false,
      ),
    },
    maximumRounds: null,
    ordersForRound(state) {
      return state.round === 1 ? firstRoundOrders() : followUpOrders(state);
    },
  };
}

function buildInitialUnits(
  mode: BattleState["mode"],
  compositionId: CompositionId,
  enemyCompositionId: CompositionId,
  playerSummons: ScenarioSummonLoadout[],
  playerNascentSpirits: ScenarioNascentSpiritLoadout[],
  setLoadouts: Record<string, SetLoadout>,
  playerHeroes: ScenarioHeroLoadout[],
  opponentLevel: number | undefined,
  accountBacked: boolean,
): Record<string, UnitState> {
  const playerComposition = getComposition(compositionId);
  const enemyComposition = getComposition(enemyCompositionId);
  const playerMember = (slot: CompositionMember["slot"]): CompositionMember => {
    const member = playerComposition.members.find((candidate) => candidate.slot === slot);
    if (!member) {
      throw new Error(`阵容 ${compositionId} 没有 ${slot} 成员。`);
    }
    return member;
  };
  const enemyMember = (slot: CompositionMember["slot"]): CompositionMember => {
    const member = enemyComposition.members.find((candidate) => candidate.slot === slot);
    if (!member) {
      throw new Error(`阵容 ${enemyCompositionId} 没有 ${slot} 成员。`);
    }
    return member;
  };

  const loadoutFor = (slot: CompositionSlot): ScenarioHeroLoadout | undefined => (
    playerHeroes.find((candidate) => candidate.slot === slot)
  );
  // Standalone preset scenarios may fill in a temporary lineup; real accounts keep only the characters actually in the party below.
  const fallbackPlayerLevel = playerHeroes.length === 0
    ? undefined
    : Math.max(...playerHeroes.map((loadout) => loadout.level));
  const playerHero = (
    id: string,
    label: string,
    slot: CompositionSlot,
    speed: number,
    overrides: Partial<BaseStats & { hp: number }>,
  ): HeroUnitState => {
    const loadout = loadoutFor(slot);
    if (!loadout) {
      const member = playerMember(slot);
      return fallbackPlayerLevel === undefined && !accountBacked
        ? hero(mode, id, label, "ours", speed, member, overrides, setLoadouts[id])
        : hero(mode,
          id,
          label,
          "ours",
          speed,
          member,
          systemHeroStatsForRoleAtLevel(fallbackPlayerLevel ?? 100, getCompositionPath(member).role),
          setLoadouts[id],
          fallbackPlayerLevel ?? 100,
          { passiveIds: [], rageAbilityIds: [] },
          undefined,
          [],
        );
    }
    // The transformation card is a separate out-of-battle modifier layered on the snapshot; level, points and equipment are not touched here.
    const state = hero(mode,
      id,
      loadout.label,
      "ours",
      speed,
      { slot, sectId: loadout.sectId as CompositionMember["sectId"], pathId: loadout.pathId },
      applyStatModifiers(loadout.combatStats, loadout.statModifiers),
      loadout.setLoadout ?? setLoadouts[id],
      loadout.level,
      {
        passiveIds: loadout.equipmentPassiveIds ?? [],
        rageAbilityIds: loadout.equipmentRageAbilityIds ?? [],
        soulFormulaIds: loadout.soulFormulaIds ?? [],
      },
      loadout.cultivation,
      loadout.combatItemSlots ?? [],
      loadout.skillIds,
      loadout.sectSkillLevels,
      loadout.realm,
      loadout.lingjueCompleted,
    );
    if (state.pathId === "spirit_link") {
      const celestial = starTalentSupportRulesFor(loadout.starTalentIds ?? [],loadout.starTalentPageId).some(r => r.nativeSkillId === 9532);
      state.abilityIds = state.abilityIds?.filter(id => id !== (celestial ? "sect_youming_difu_spirit_link_spirit_call" : "sect_youming_difu_spirit_link_3322"));
    }
    if ((state.level ?? 0) >= 90 && loadout.treasures) {
      const { ranks, power } = loadout.treasures;
      state.starTalentBattle = { ...state.starTalentBattle, treasurePower: power, treasureRanks: ranks };
      for (const id of Object.keys(ranks)) {
        const item = treasureById.get(Number(id))!;
        if (item.kind === "active") state.abilityIds!.push("treasure_" + item.skill);
      }
    } else if ((state.level ?? 0) >= 90 && loadout.treasure?.startsWith("treasure_") && specialMoves[loadout.treasure]) {
      state.abilityIds!.push(loadout.treasure);
      // One charge of spirit dust (01396) for the equipped practice treasure.
      state.starTalentBattle = {...state.starTalentBattle, treasurePower:500};
    }
    if ((state.level ?? 0) >= 90 && loadout.jadeFan) state.starTalentBattle = { ...state.starTalentBattle, jadeFan: true };
    if (accountBacked) state.playerControlled = true;
    if (loadout.combatItemSourceIndices) state.combatItemsFromBackpack = true;
    state.rage = loadout.initialRage ?? 0;
    if (loadout.transformationBaseStats) {
      state.transformationBaseStats = applyPersistentSetBonus(loadout.transformationBaseStats, loadout.setLoadout ?? setLoadouts[id]);
      state.transformationBaseModelId = loadout.transformationBaseModelId;
    }
    if (loadout.attributePoints) state.attributePoints = { ...loadout.attributePoints };
    if (loadout.teamModifiers) state.teamModifiers = { ...loadout.teamModifiers };
    if (loadout.spirit) state.spirit = structuredClone(loadout.spirit);
    if (loadout.runeDestinyId) state.runeDestinyId = loadout.runeDestinyId;
    if (loadout.friendships) {
      state.friendships = Object.fromEntries(Object.entries(loadout.friendships).map(([slot, value]) => [`ours-${slot}`, value!]));
    }
    if (loadout.starTalentPageId !== undefined) state.starTalentPageId = loadout.starTalentPageId;
    if (loadout.starTalentIds !== undefined) {
      state.starTalentIds = [...loadout.starTalentIds];
      const learned = new Set(loadout.starTalentIds.map(id => nativeStarTalentDefinition(id)?.sourceSkillId));
      state.abilityIds = [...(state.abilityIds ?? []), ...starMoveIdsFor(state.sectId, state.pathId, id => learned.has(id))];
    }
    if (loadout.starTalentResonanceEffectId !== undefined) {
      state.starTalentResonanceEffectId = loadout.starTalentResonanceEffectId;
    }
    if (loadout.starTalentResonanceLevel !== undefined) {
      state.starTalentResonanceLevel = loadout.starTalentResonanceLevel;
    }
    if (loadout.weaponPhysicalAttack !== undefined) state.weaponPhysicalAttack = loadout.weaponPhysicalAttack;
    if (loadout.modelId) state.modelId = loadout.modelId;
    if (loadout.nativeDyeColors !== undefined && loadout.transformationBaseModelId === undefined) {
      state.nativeDyeColors = [...loadout.nativeDyeColors];
    }
    if (loadout.wearingJinyi && loadout.transformationBaseModelId === undefined) state.wearingJinyi = true;
    if (loadout.nativeWeaponAppearanceId) state.nativeWeaponAppearanceId = loadout.nativeWeaponAppearanceId;
    if (loadout.nativeWeaponDyeColorId !== undefined && loadout.transformationBaseModelId === undefined) {
      state.nativeWeaponDyeColorId = loadout.nativeWeaponDyeColorId;
    }
    if (loadout.characterId !== undefined) {
      state.characterId = loadout.characterId;
      if (loadout.characterTier !== undefined) state.characterTier = loadout.characterTier;
      state.rage = Math.min(150, (state.rage ?? 0) + (nativeTraitEffects(loadout.characterId, loadout.characterTier).initialRage ?? 0));
      const characterAbilityId = characterAbilityIdFor(loadout.characterId);
      if (characterAbilityId) state.abilityIds = [...(state.abilityIds ?? []), characterAbilityId];
    }
    return state;
  };

  /** Enemy preset team: placed by the level curve when a level is given, otherwise keeps the original full-level template. */
  const enemyHero = (
    id: string,
    label: string,
    slot: CompositionSlot,
    speed: number,
    overrides: Partial<BaseStats & { hp: number }>,
  ): HeroUnitState => {
    const member = enemyMember(slot);
    if (opponentLevel === undefined) {
      return hero(mode, id, label, "enemy", speed, member, overrides, setLoadouts[id]);
    }
    return hero(mode,
      id,
      label,
      "enemy",
      speed,
      member,
      systemHeroStatsForRoleAtLevel(opponentLevel, getCompositionPath(member).role),
      setLoadouts[id],
      opponentLevel,
    );
  };
  const playerSummonFor = (slot: number): ScenarioSummonLoadout | undefined =>
    playerSummons.find((entry, index) => (entry.partyIndex ?? index) === slot);
  const playerNascentSpiritFor = (slot: NascentSpiritSlot): ScenarioNascentSpiritLoadout | undefined =>
    playerNascentSpirits.find(entry => entry.slot === slot);
  const ownedSummonStats = (loadout: ScenarioSummonLoadout | undefined): Partial<BaseStats & { hp: number }> => {
    const stats = playerSummonStats(loadout);
    const ownerSlot = loadout?.partyIndex === undefined ? undefined : PARTY_SLOTS[loadout.partyIndex];
    const fortune = ownerSlot === undefined ? 0 : loadoutFor(ownerSlot)?.combatStats.fortune ?? 0;
    return fortune === 0 ? stats : { ...stats, fortune };
  };
  const enemySummonStats = (
    overrides: Partial<BaseStats & { hp: number }>,
  ): Partial<BaseStats & { hp: number }> => {
    if (opponentLevel === undefined) {
      return overrides;
    }
    const stats = heroStatsForRoleAtLevel(opponentLevel, "physical");
    return {
      maxHp: stats.maxHp,
      physicalAttack: stats.physicalAttack,
      physicalDefense: stats.physicalDefense,
      magicDefense: stats.magicDefense,
      maxMp: 0,
      magicAttack: 0,
    };
  };

  const nascentSpiritUnits = ([1, 2] as const).flatMap((slot) => {
    const loadout = playerNascentSpiritFor(slot);
    return loadout === undefined ? [] : [nascentSpirit(loadout, "ours", playerHeroes[0]?.teamModifiers?.formationId)];
  });

  const units = [
    playerHero("ours-seal", "我方·封印", "seal", 120, { physicalAttack: 840, magicAttack: 1_120 }),
    playerHero("ours-support", "我方·辅助", "support", 115, { physicalDefense: 780, magicDefense: 860 }),
    playerHero("ours-physical-a", "我方·物理1", "physical-a", 105, { physicalAttack: 1_550, physicalDefense: 740 }),
    playerHero("ours-physical-b", "我方·物理2", "physical-b", 100, { physicalAttack: 1_500, physicalDefense: 720 }),
    playerHero("ours-magic", "我方·法系", "magic", 95, {
      hp: 1_300,
      maxHp: 1_300,
      magicAttack: 1_580,
      magicDefense: 480,
    }),
    summon(mode, "ours-summon-a", playerSummonFor(0)?.label ?? "我方·召唤兽1", "ours", 90, [], ownedSummonStats(playerSummonFor(0)), playerSummonFor(0)),
    summon(mode, "ours-summon-b", playerSummonFor(1)?.label ?? "我方·召唤兽2", "ours", 88, [], ownedSummonStats(playerSummonFor(1)), playerSummonFor(1)),
    summon(mode, "ours-summon-c", playerSummonFor(2)?.label ?? "我方·召唤兽3", "ours", 86, [], ownedSummonStats(playerSummonFor(2)), playerSummonFor(2)),
    summon(mode, "ours-summon-d", playerSummonFor(3)?.label ?? "我方·召唤兽4", "ours", 84, [], ownedSummonStats(playerSummonFor(3)), playerSummonFor(3)),
    summon(mode,
      "ours-summon-ghost",
      playerSummonFor(4)?.label ?? "我方·召唤兽5",
      "ours",
      82,
      playerSummonFor(4) ? [] : ["summon.delayedRevive"],
      ownedSummonStats(playerSummonFor(4)),
      playerSummonFor(4),
    ),
    ...nascentSpiritUnits,
    enemyHero("enemy-seal", "敌方·封印", "seal", 118, { physicalAttack: 860, magicAttack: 1_100 }),
    enemyHero("enemy-support", "敌方·辅助", "support", 112, { physicalDefense: 780, magicDefense: 860 }),
    enemyHero("enemy-magic-a", "敌方·法系1", "magic", 110, { magicAttack: 1_560, magicDefense: 660 }),
    enemyHero("enemy-magic-b", "敌方·法系2", "physical-b", 102, { magicAttack: 1_520, magicDefense: 640 }),
    enemyHero("enemy-physical", "敌方·物理", "physical-a", 92, { physicalAttack: 1_500, physicalDefense: 760 }),
    summon(mode, "enemy-summon-a", "敌方·召唤兽1", "enemy", 89, [], enemySummonStats({ hp: 1_100, maxHp: 1_100 }), undefined, opponentLevel),
    summon(mode, "enemy-summon-b", "敌方·召唤兽2", "enemy", 87, [], enemySummonStats({}), undefined, opponentLevel),
    summon(mode, "enemy-summon-c", "敌方·召唤兽3", "enemy", 85, [], enemySummonStats({}), undefined, opponentLevel),
    summon(mode, "enemy-summon-d", "敌方·召唤兽4", "enemy", 83, [], enemySummonStats({}), undefined, opponentLevel),
    summon(mode, "enemy-summon-ghost", "敌方·召唤兽5", "enemy", 81, ["summon.delayedRevive"], enemySummonStats({
      hp: 800,
      maxHp: 800,
    }), undefined, opponentLevel),
  ];

  // Command: the belt divine power gives entering player summons an attack bonus. It is a cross-unit entry effect,
  // so it is issued here rather than in one hero's own construction.
  for (const entry of equipmentPassiveEntries(playerHeroes.flatMap((loadout) => loadout.equipmentPassiveIds ?? []))) {
    if (entry.kind !== "summonAttackUp") continue;
    for (const unit of units) {
      if (unit.kind !== "summon" || unit.side !== "ours") continue;
      unit.statuses = [
        ...unit.statuses,
        {
          statusId: "attackUp",
          sourceId: unit.id,
          remainingRounds: entry.remainingRounds,
          amount: entry.amount,
          attackScope: "physical",
        },
      ];
    }
  }

  let enemyHeroIndex = 0;
  let enemySummonIndex = 0;
  let playerSummonIndex = 0;
  for (const unit of units) {
    if (unit.kind === "hero") {
      unit.modelId = unit.side === "ours"
        ? playerHeroes.find((loadout) => loadout.slot === heroSlotOf(unit.id))?.modelId
          ?? PLAYER_HERO_MODELS[heroSlotOf(unit.id)]
          ?? "npc-guard"
        : ENEMY_HERO_MODELS[enemyHeroIndex++ % ENEMY_HERO_MODELS.length];
    } else if (unit.kind === "summon") {
      if (unit.side === "ours") {
        const index = playerSummonIndex++;
        unit.summonOwnerId = `ours-${PARTY_SLOTS[index]}`;
        unit.collectionSummonId = playerSummonFor(index)?.id;
        const owner = units.find(entry => entry.id === unit.summonOwnerId);
        if (owner?.kind === "hero") applySummonFormation(unit, owner);
        if (owner?.starTalentBattle?.treasureRanks?.[2104]) unit.starTalentBattle = { ...unit.starTalentBattle, openingPet: true };
        if (owner?.combatItemSlots) {
          unit.combatItemOwnerId = owner.id;
          unit.combatItemSlots = owner.combatItemSlots.map(slot => slot ? { ...slot } : null);
        }
        unit.modelId = playerSummonFor(index)?.modelId ?? DEFAULT_PLAYER_SUMMON_MODELS[index % DEFAULT_PLAYER_SUMMON_MODELS.length];
      } else {
        unit.modelId = ENEMY_SUMMON_MODELS[enemySummonIndex++ % ENEMY_SUMMON_MODELS.length];
      }
    }
  }

  const summonIds = ["ours-summon-a", "ours-summon-b", "ours-summon-c", "ours-summon-d", "ours-summon-ghost"];
  const activeUnits = accountBacked
    ? units.filter((unit) => {
      if (unit.side !== "ours") return true;
      if (unit.kind === "hero") return loadoutFor(heroSlotOf(unit.id) as CompositionSlot) !== undefined;
      if (unit.kind === "nascent-spirit") return playerNascentSpiritFor(unit.slot) !== undefined;
      const index = summonIds.indexOf(unit.id);
      return playerSummonFor(index) !== undefined && loadoutFor(PARTY_SLOTS[index]!) !== undefined;
    })
    : units;
  return Object.fromEntries(activeUnits.map((unit) => [unit.id, unit]));
}

function heroSlotOf(unitId: string): string {
  return unitId.replace(/^ours-/, "");
}

function playerSummonStats(loadout: ScenarioSummonLoadout | undefined): Partial<BaseStats & { hp: number }> {
  return loadout?.combatStats ?? {};
}

function applyStatModifiers(baseStats: BaseStats, modifiers: Partial<BaseStats> | undefined): BaseStats {
  if (!modifiers) return baseStats;
  let result = { ...baseStats } as Record<keyof BaseStats, number | undefined>;
  for (const [key, amount] of Object.entries(modifiers) as Array<[keyof BaseStats, number | undefined]>) {
    if (amount === undefined) continue;
    if (key === "physicalAttack") {
      result = withPhysicalAttack(result as BaseStats, (result.physicalAttack ?? 0) + amount) as typeof result;
      continue;
    }
    result[key] = Math.max(0, (result[key] ?? 0) + amount);
  }
  return result as BaseStats;
}

/** The non-attribute data that equipment brings into battle. */
interface EquipmentSnapshot {
  passiveIds: readonly string[];
  rageAbilityIds: readonly string[];
  soulFormulaIds?: readonly string[];
}

function hero(
  mode: BattleState["mode"],
  id: string,
  label: string,
  side: UnitState["side"],
  speed: number,
  member?: CompositionMember,
  overrides: Partial<BaseStats & { hp: number }> = {},
  setLoadout?: SetLoadout,
  level = 100,
  equipmentSnapshot: EquipmentSnapshot = { passiveIds: [], rageAbilityIds: [] },
  cultivation?: CultivationLevels,
  combatItemSlots?: Array<InventorySlot | null>,
  skillIds?: string[],
  sectSkillLevels?: number[],
  realm: import("./world/experience-curve").PlayerRealm = "mortal",
  lingjueCompleted = false,
): HeroUnitState {
  const { hp: _ignoredHp, ...statOverrides } = overrides;
  const baseStats: BaseStats = {
    maxHp: overrides.maxHp ?? 5_200,
    maxMp: overrides.maxMp ?? 1_200,
    physicalAttack: overrides.physicalAttack ?? 1_120,
    physicalDefense: overrides.physicalDefense ?? 680,
    magicAttack: overrides.magicAttack ?? 1_100,
    magicDefense: overrides.magicDefense ?? 680,
    speed: overrides.speed ?? speed,
    // Summons were always spread in full, but heroes used to take only the seven core fields above,
    // so crit rate, hit rate and seal hit in the snapshot were silently dropped. Spreading fills them in.
    ...statOverrides,
  };

  const equippedStats = applyPersistentSetBonus(baseStats, setLoadout);
  // The panel part of transformation card skills is written once at scenario entry; the skills' conditional effects are still
  // handled by the existing summon skill resolver through HeroUnit.skillIds, so character and summon rules do not drift apart.
  const transformedStats = applyTransformationSkillStats(equippedStats, skillIds ?? [], level);
  const setAbilityId = getSetAbilityId(setLoadout);
  const skillLevels = sectSkillLevelFields(sectSkillLevels);
  const abilityIds = member
    ? [
        ...getCompositionPath(member).abilityIds.filter((abilityId) => {
          const ability = getAbility(abilityId);
          // Filter out soul formulas (added separately from the equipment snapshot).
          if (ability.soulFormula === true || isSoulFormulaAbilityId(abilityId)) return false;
          return hasLearnedSectSkill(ability, { level, ...skillLevels }, realm, lingjueCompleted);
        }),
        "basicAttack", "defend", "useItem",
      ]
    : [];
  for (const soulFormulaId of equipmentSnapshot.soulFormulaIds ?? []) {
    if (!abilityIds.includes(soulFormulaId)) {
      abilityIds.push(soulFormulaId);
    }
  }
  if (setAbilityId !== undefined && !abilityIds.includes(setAbilityId)) {
    abilityIds.push(setAbilityId);
  }
  // A divine skill is just a normal unlocked command; the same divine skill on two pieces appears only once.
  for (const rageAbilityId of equipmentSnapshot.rageAbilityIds) {
    if (!abilityIds.includes(rageAbilityId)) {
      abilityIds.push(rageAbilityId);
    }
  }

  return new HeroUnit({
    id,
    label,
    side,
    kind: "hero",
    condition: "active",
    baseStats: transformedStats,
    hp: overrides.hp ?? transformedStats.maxHp,
    mp: transformedStats.maxMp,
    rage: 0,
    level,
    ...skillLevels,
    ...(setLoadout === undefined ? {} : { setLoadout }),
    combatItemSlots: combatItemSlots ?? createCombatConsumableSlots(),
    consumablesUsed: 0,
    statuses: [],
    ...(cultivation === undefined ? {} : { cultivation }),
    ...(member
      ? {
          sectId: member.sectId,
          pathId: member.pathId,
          role: getCompositionPath(member).role,
          abilityIds,
        }
      : {}),
    ...(equipmentSnapshot.passiveIds.length === 0
      ? {}
      : { equipmentPassiveIds: [...equipmentSnapshot.passiveIds] }),
    ...(equipmentSnapshot.rageAbilityIds.length === 0
      ? {}
      : { equipmentRageAbilityIds: [...equipmentSnapshot.rageAbilityIds] }),
    ...(skillIds === undefined || skillIds.length === 0 ? {} : { skillIds: [...skillIds] }),
  }, mode).toState();
}

function summon(
  mode: BattleState["mode"],
  id: string,
  label: string,
  side: UnitState["side"],
  speed: number,
  traits: SummonUnitState["traits"] = [],
  overrides: Partial<BaseStats & { hp: number }> = {},
  loadout?: ScenarioSummonLoadout,
  level = loadout?.level ?? 100,
): SummonUnitState {
  const { hp: _ignoredHp, ...statOverrides } = overrides;
  const baseStats: BaseStats = {
    maxHp: overrides.maxHp ?? 4_200,
    maxMp: overrides.maxMp ?? 0,
    physicalAttack: overrides.physicalAttack ?? 980,
    physicalDefense: overrides.physicalDefense ?? 660,
    magicAttack: overrides.magicAttack ?? 0,
    magicDefense: overrides.magicDefense ?? 600,
    speed: overrides.speed ?? speed,
    ...statOverrides,
    ...(loadout?.summonRuneEffects === undefined ? {} : encodeSummonRuneEffects(loadout.summonRuneEffects)),
  };

  const combinedTraits = [...new Set([...traits, ...(loadout?.traits ?? [])])];
  const skills = loadout?.skills ?? [];
  const phantom = loadout?.skillIds?.includes("phantom-entry");
  const superHidden = loadout?.skillIds?.includes("mhxy-super-invisibility");
  const invisibilityTier = superHidden ? 2 : phantom ? 1 : summonSkillValue({ hasSummonSkill: skill => loadout?.skillIds?.includes(skill) ?? false }, "invisibility", 1, 2);
  // Stealth enters at the tier's minimum rounds; extra rounds are rolled by `assignEntryInvisibilityRolls` with this battle's seed.
  const invisibilityCost = phantom || superHidden ? 0 : level * 3;
  const entersHidden = invisibilityTier > 0 && baseStats.maxMp >= invisibilityCost;

  return new SummonUnit({
    id,
    label,
    side,
    kind: "summon",
    level,
    condition: "active",
    baseStats,
    hp: overrides.hp ?? baseStats.maxHp,
    mp: entersHidden ? baseStats.maxMp - invisibilityCost : baseStats.maxMp,
    rage: 0,
    ...(skills.length === 0 ? {} : { skills }),
    ...(loadout?.blessingUpgrades ? { blessingUpgrades: loadout.blessingUpgrades } : {}),
    ...(loadout?.starBattle ? { starBattle: loadout.starBattle } : {}),
    ...(loadout?.abilityIds === undefined ? {} : { abilityIds: [...loadout.abilityIds] }),
    ...(loadout?.speciesId ? { speciesId: loadout.speciesId } : {}),
    ...(loadout?.skillIds === undefined ? {} : { skillIds: [...loadout.skillIds] }),
    ...(loadout?.attributePoints === undefined ? {} : { attributePoints: { ...loadout.attributePoints } }),
    ...(loadout?.beastTaming === undefined ? {} : { beastTaming: structuredClone(loadout.beastTaming) }),
    ...(loadout?.cultivation === undefined ? {} : { cultivation: loadout.cultivation }),
    ...(loadout?.nativeDyeColors === undefined ? {} : { nativeDyeColors: [...loadout.nativeDyeColors] }),
    ...(loadout?.adornment === undefined ? {} : { adornment: loadout.adornment }),
    traits: combinedTraits,
    statuses: [
      // With a stealth skill book already present, Shunyin's 1-round stealth is covered by the longer stealth and not written twice.
      ...summonEntryStatuses(loadout?.skillIds ?? [], id)
        .filter(status => !(entersHidden && status.statusId === "stealthed")),
      ...(["momentum", "intimidation"] as const).flatMap(statusId => {
        const sourceSkillId = loadout?.skillIds?.find(skill => skill === statusId || skill === `advanced-${statusId}`);
        return sourceSkillId ? [{ statusId, sourceSkillId, sourceId: id, remainingRounds: 2 }] : [];
      }),
      ...(entersHidden
        ? [{ statusId: "stealthed" as const, sourceId: id,
            remainingRounds: invisibilityTier === 2 ? 3 : 2 }] : []),
      ...(loadout?.skillIds?.includes("birthright")
        ? [{ statusId: "shield" as const, sourceId: id, sourceSkillId: "birthright", remainingRounds: 2,
            amount: Math.floor((overrides.hp ?? baseStats.maxHp) * 0.3) }] : []),
      // Shengdao Zhi Jian: when carried, gains a shield of attack x 40% on entering battle.
      ...(loadout?.skillIds?.includes("holy-sword")
        ? [{ statusId: "shield" as const, sourceId: id, remainingRounds: SUMMON_SKILL.holySwordEntryShieldRounds,
            amount: Math.floor(baseStats.physicalAttack * SUMMON_SKILL.holySwordEntryShieldBps / 10_000) }] : []),
    ],
    ghostReviveHp: Math.max(1, Math.floor(baseStats.maxHp * 0.25)),
  }, mode).toState();
}

/** Nascent spirit entry unit: in non-player battles the default nascent spirit enters at the start; otherwise it is called with the "nascent spirit" command. */
export function nascentSpirit(loadout: ScenarioNascentSpiritLoadout, side: UnitState["side"], formationId?: string): NascentSpiritUnitState {
  return {
    id: nascentSpiritUnitId(side, loadout.slot),
    label: loadout.label,
    side,
    kind: "nascent-spirit",
    // Spirits share the team's matchup but occupy neither a hero seat nor a pet seat.
    ...(formationId ? { teamModifiers: { formationId } } : {}),
    condition: "active",
    modelId: loadout.modelId,
    baseStats: { ...loadout.combatStats },
    hp: loadout.combatStats.maxHp,
    mp: loadout.combatStats.maxMp,
    rage: 0,
    level: loadout.level,
    ...(loadout.sectId === undefined ? {} : { sectId: loadout.sectId }),
    ...(loadout.skillLevel === undefined ? {} : { skillLevel: loadout.skillLevel }),
    abilityIds: [...loadout.abilityIds],
    slot: loadout.slot,
    position: loadout.position,
    spiritId: loadout.id,
    ...(loadout.quality === undefined ? {} : { quality: loadout.quality }),
    ...(loadout.skillIds === undefined || loadout.skillIds.length === 0 ? {} : { skillIds: [...loadout.skillIds] }),
    ...(loadout.beastTaming === undefined ? {} : { beastTaming: structuredClone(loadout.beastTaming) }),
    ...(loadout.revivable === undefined ? {} : { revivable: loadout.revivable }),
    ...(loadout.attributePoints === undefined ? {} : { attributePoints: { ...loadout.attributePoints } }),
    statuses: [],
  };
}

/** A wild capturable summon fielded as an enemy: same panel, skills and entry statuses as player summons, so it looks the same after capture. */
export function createEncounterSummonUnit(loadout: ScenarioSummonLoadout, id: string, label: string, side: UnitState["side"]): SummonUnitState {
  // Wild summons are fielded only as enemies in non-player battles.
  return { ...summon("pve", id, label, side, 90, [], playerSummonStats(loadout), loadout), modelId: loadout.modelId };
}

/** Summoning mid-battle uses the same panel, skills and entry statuses as at the start. */
export function createPlayerBattleSummon(loadout: ScenarioSummonLoadout, id: string, owner: HeroUnitState, mode: BattleState["mode"]): SummonUnitState {
  const unit = {
    ...summon(mode, id, loadout.label, owner.side, 90, [], {
      ...playerSummonStats(loadout), fortune: owner.baseStats.fortune ?? 0,
    }, loadout),
    modelId: loadout.modelId,
    collectionSummonId: loadout.id,
    summonOwnerId: owner.id,
    combatItemOwnerId: owner.id,
  };
  applySummonFormation(unit, owner);
  return unit;
}

function firstRoundOrders(): RoundOrders {
  return [
    action("ours-seal", "seal", ["enemy-magic-a"]),
    action("ours-support", "attackUp", ["ours-physical-a"]),
    action("enemy-support", "attackUp", ["enemy-physical"]),
    action("enemy-magic-a", "magicBurst", ["ours-physical-a", "ours-physical-b", "ours-magic"]),
    action("ours-physical-a", "physicalStrike", ["enemy-summon-a"]),
    action("enemy-magic-b", "poisonHex", ["ours-summon-ghost"]),
    action("ours-physical-b", "physicalSweep", ["enemy-summon-ghost", "enemy-physical"]),
    action("ours-magic", "magicBurst", ["enemy-summon-b", "enemy-physical", "enemy-support"]),
    action("enemy-physical", "physicalStrike", ["ours-magic"]),
    action("ours-summon-a", "basicAttack", ["enemy-magic-a"]),
    action("enemy-summon-a", "basicAttack", ["ours-physical-a"]),
    action("ours-summon-b", "basicAttack", ["enemy-magic-a"]),
    action("enemy-summon-b", "basicAttack", ["ours-physical-a"]),
    action("ours-summon-c", "basicAttack", ["enemy-magic-a"]),
    action("enemy-summon-c", "basicAttack", ["ours-physical-a"]),
    action("ours-summon-d", "basicAttack", ["enemy-magic-a"]),
    action("enemy-summon-d", "basicAttack", ["ours-physical-a"]),
    action("ours-summon-ghost", "basicAttack", ["enemy-magic-a"]),
    action("enemy-summon-ghost", "basicAttack", ["ours-physical-a"]),
  ];
}

function followUpOrders(state: BattleState): RoundOrders {
  return Object.values(state.units)
    .filter((unit) => unit.condition === "active" && unit.kind !== "hero")
    .sort((left, right) => left.id.localeCompare(right.id))
    .flatMap((unit) => {
      const target = firstActiveOpponent(state, unit.side, unit.id.endsWith("summon-ghost"));
      return target ? [action(unit.id, "basicAttack", [target.id])] : [];
    });
}

function firstActiveOpponent(
  state: BattleState,
  side: UnitState["side"],
  isGhostReviveWitness = false,
): UnitState | undefined {
  const opposingSide = side === "ours" ? "enemy" : "ours";
  const candidates = Object.values(state.units)
    .filter((unit) => unit.side === opposingSide && unit.condition === "active")
    .sort((left, right) => left.id.localeCompare(right.id))[0];

  if (!isGhostReviveWitness) {
    return candidates;
  }

  const witnessTargetId = side === "ours" ? "enemy-support" : "ours-support";
  const witnessTarget = state.units[witnessTargetId];
  return witnessTarget?.condition === "active" ? witnessTarget : candidates;
}

function action(actorId: string, abilityId: RoundOrder["abilityId"], targetIds?: string[]): RoundOrder {
  return { actorId, abilityId, targetIds };
}

/**
 * Entry duration of stealth skill books: normal stealth 2-3 rounds, advanced stealth 3-5 rounds. Unit creation writes only
 * the minimum; this rolls the extra rounds for summons that have not rolled entry randomness yet. Must be called before
 * `assignEntrySpeedRolls`; both share the "not yet rolled" check.
 */
export function assignEntryInvisibilityRolls(state: BattleState, random: RandomSource): void {
  for (const unit of Object.values(state.units).sort((left, right) => left.id.localeCompare(right.id))) {
    if (unit.kind !== "summon" || unit.speedRollBps !== undefined) continue;
    const tier = unit.skillIds?.includes("mhxy-super-invisibility") ? 2 : unit.skillIds?.includes("phantom-entry") ? 1
      : summonSkillValue({ hasSummonSkill: skill => unit.skillIds?.includes(skill) ?? false }, "invisibility", 1, 2);
    const stealth = unit.statuses.find(status => status.statusId === "stealthed" && status.sourceId === unit.id && status.sourceSkillId === undefined);
    if (tier === 0 || stealth === undefined) continue;
    const rollBps = random({ round: state.round, actionId: "entry", sourceId: unit.id, targetId: unit.id, checkId: "invisibility-rounds" });
    stealth.remainingRounds += Math.floor(rollBps * (tier === 2 ? 3 : 2) / BASIS_POINTS);
  }
}

/** A player character's seven main skill levels, also recording the highest for contexts that do not depend on the move. */
function sectSkillLevelFields(levels: number[] | undefined): { skillLevel?: number; sectSkillLevels?: number[] } {
  return levels === undefined ? {} : { skillLevel: Math.max(...levels), sectSkillLevels: [...levels] };
}
