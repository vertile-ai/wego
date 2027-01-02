import { formationSkillValues } from "../formations";
import { canUnitFlee } from "../flee";
import { unitSkillLevel } from "../skill-level";
import { Battle } from "../battle";
import { statusIsDispellable } from "../status-classes";
import { getSectPath } from "../sects";
import { starTalentPhysicalRulesFor } from "../star-talent-physical";
import { getSetSkillLevel } from "../sets";
import type { CombatRulesConfig } from "../rules";
import { createEventCollector as createEngineEventCollector } from "../../battle/event-collector";
import { BattleUnit, HeroUnit } from "../unit";
import { nativeTraitEffects, type NativeTraitEffects } from "../native-character-traits";
import type { AbilityDefinition, AbilityId, BattleEvent, BattleEventInput, BattleTime, BaseStats, CharacterId, DamageKind, DamageOrigin, DamageTag, RoundOrder, SideId, SpellElement, StatusInstance, SummonSkillCheckId, UnitId, UnitState } from "../types";
import { hasNativeStarTalent } from "./star-talent-physical";

/** Triggers with no action of their own, fired only by other effects: damage from these triggers is always passive damage. */
const PASSIVE_DAMAGE_TRIGGERS: ReadonlySet<NonNullable<DamageRequest["trigger"]>> = new Set([
  "poison-detonation", "healing-reversal", "bound", "life-guard",
  "thorn-ward", "reflection", "self-sacrifice", "desperate-strike",
  "guixu-link", "treasure-follow-up", "protect", "auto-protect", "rune-destiny",
]);

/**
 * Decides whether a damage request is active or passive damage (defined in DamageOrigin).
 * Priority: explicit damageOrigin > passive trigger > presence of actionId (round-end resolution has no actionId).
 * Counters, follow-ups, combos, equipment splash, extra Star Burst hits and similar reuse the original action and have no
 * passive trigger, so they are active damage.
 */
export function damageOriginOf(request: Pick<DamageRequest, "damageOrigin" | "trigger" | "actionId">): DamageOrigin {
  if (request.damageOrigin !== undefined) return request.damageOrigin;
  if (request.trigger !== undefined && PASSIVE_DAMAGE_TRIGGERS.has(request.trigger)) return "passive";
  return request.actionId === undefined ? "passive" : "active";
}

export interface EventCollector {
  primaryTargetId?: UnitId;
  peachFeastActionId?: string;
  azureLuanUsers?: Set<BattleUnit>;
  buildup?: { actionId: string; sourceId: UnitId; bonusBps: number };
  spellSurgeByCast?: Map<string, number>;
  tickId?: string;
  /** Douzhuan Xingyi intercepts only once across the multiple hits of the same action. */
  douturnBlockedTargets?: Set<string>;
  /** Event index already processed by the "seal removed" star-sky nodes. */
  removedSealCursor?: number;
  /** Event index Yu Jun Tong Zui has processed up to. */
  sharedDrunkCursor?: number;
  /** Event index the physical star-sky nodes have processed up to. */
  physicalReactionCursor?: number;
  dispelledSeals?: Array<{ actionId: string; targetId: UnitId; status: StatusInstance }>;
  emit: (input: BattleEventInput) => BattleEvent;
  events: BattleEvent[];
  round?: number;
}

export interface DamageRequest {
  strike?: import("../rules").StrikeScale;
  /** Element of the four spell schools; regular spells and fixed damage with an explicit element both count for absorption. */
  element?: SpellElement;
  sourceId: UnitId;
  targetId: UnitId;
  actionId?: string;
  damageKind: DamageKind;
  /** Explicit damage origin; when absent it is inferred from trigger and actionId, see damageOriginOf. */
  damageOrigin?: DamageOrigin;
  basePower: number;
  /** Attack stats after the berserk check made in advance, shared by a simultaneous group attack. */
  sourceStatsSnapshot?: BaseStats;
  frenzyHandledByGroup?: boolean;
  /** Temporary panel physical attack bonus from a charged strike, still resolved by the shared defense formula. */
  attackPowerBonusBps?: number;
  /** Skill multiplier that affects only this damage result; 10_000 means unchanged. */
  damageMultiplierBps?: number;
  damageTags?: readonly DamageTag[];
  defenseIgnoreBps?: number;
  defenseIgnoreSummonBps?: number;
  criticalChanceBonusBps?: number;
  criticalChanceMultiplierBps?: number;
  nonCriticalFirstHitBonusBps?: number;
  primaryTargetBonusBps?: number;
  /** Impact only checks the main target of this attack. */
  isPrimaryTarget?: boolean;
  /** Total selected targets, for group vs single-target passive differences. */
  targetCount?: number;
  /** Whether this damage comes from a Donghai Longgong sect group spell. */
  isDonghaiGroupSpell?: boolean;
  /** Whether this damage comes from a Mowang Shan sect spell; Rongyi only boosts this kind of damage. */
  isMowangSectSpell?: boolean;
  sourceHealTarget?: "source" | "lowestAlly";
  sourceHealBps?: number;
  sourceHealOnDefeatBps?: number;
  sourceHealInjuryBps?: number;
  sourceHealInjuryOnDefeatBps?: number;
  /** Whether this damage comes from a sect attack of the Tianmo Anxi path. */
  isTianmoShadowStrikeSkill?: boolean;
  /** Whether this damage comes from a thunder sect spell of the Qixing Zhouhun path. */
  isQixingCurseSpell?: boolean;
  trigger?: "poison-detonation" | "healing-reversal" | "bound" | "life-guard"
    | "thorn-ward" | "equipment-splash" | "equipment-follow-up" | "guaxiang-chase" | "self-sacrifice"
    | "taming-chain" | "taming-agility" | "taming-victory" | "taming-counter" | "taming-struggle"
    | "counterattack" | "magic-counterattack" | "reflection" | "combo" | "magic-combo" | "pursuit" | "distant-strike" | "flame-slash" | "first-strike" | "desperate-strike" | "execute" | "rune-destiny"
    | "protect" | "ancient-charm" | "guixu-link" | "treasure-follow-up" | "auto-protect" | "shadow-raid" | "puppet-chase" | "element-mastery" | "azure-luan" | "victory-rush" | "soul-snare" | "falling-embers" | "thunder-calamity";
  /** Guixu tongtiao sharing already applied; recursion does not share again. */
  guixuLinkShared?: true;
  /** Jiling succeeded for this hit, including any recursive resolution. */
  soulSilenceResolved?: true;
  /** Cap stated by the skill, applied after formation, critical and other bonuses. */
  maximumAmount?: number;
  /** Divide the final hit before each recipient uses its own shields. */
  splitLinkedDamage?: (amount: number) => number;
  /** The skill's own physical hit bonus. */
  hitRateBonusBps?: number;
  /** Hit value a physical skill adds per level; when absent, uses the shared coefficient in rules.ts. */
  skillHitPerLevel?: number;
  alwaysHits?: boolean;
  /** The acting skill; summon skills get bonuses by skill (Leiguang Shan, Fanjiang Daohai). */
  abilityId?: AbilityId;
  /** Only Siling Jue uses this to bypass spell mitigation and immunity; other skills must not set it. */
  bypassMagicMitigation?: boolean;
  hitIndex?: number;
  recordSpellMark?: boolean;
  /** Skills that cause injury write actual HP lost into injury at this basis-point ratio; without it, no injury. */
  injuryBps?: number;
  /** A guard redirect may recurse only once, preventing guards from redirecting each other. */
  towerGuardRedirected?: boolean;
}
/** Each effective use of Xingshi Zourou lowers the caster's physical and magic defense by 5%, stacking up to 30%. */
export const WALKING_CORPSE_DEFENSE_STEP_BPS = 500;
export const WALKING_CORPSE_DEFENSE_CAP_BPS = 3_000;
export const WALKING_CORPSE_MAX_USES = WALKING_CORPSE_DEFENSE_CAP_BPS / WALKING_CORPSE_DEFENSE_STEP_BPS;
export const TIANGONG_SUPPRESS_ABILITY_ID = "sect_lingxiao_tiangong_exorcist_seal_suppress";

/** Taiyi Thunder itself, and Heavenly Thunder, which casts one Taiyi Thunder and shares its star effects (native 1426). */
export function isTaiyiShenLeiAbilityId(abilityId: string | undefined): boolean {
  return abilityId === "sect_qixing_fangcun_curse_script_taiyi_thunder"
    || abilityId === "sect_qixing_fangcun_curse_script_dream_dominion";
}

export function isQixingCurseSpellAbility(ability: AbilityDefinition | undefined): boolean {
  return ability?.sectId === "qixing_fangcun"
    && ability.pathId === "curse_script"
    && ability.tags.includes("spell");
}

export interface RandomContext {
  readonly round: number;
  readonly actionId?: string;
  readonly sourceId: UnitId;
  readonly targetId: UnitId;
  readonly checkId:
    | `star-talent.${string}`
    | "rune-destiny"
    | "damage-variance"
    | "seal-hit"
    | "invisibility-rounds"
    | "retarget-defeated"
    | "retarget-hidden"
    | "retarget-status-present"
    | "summon.divine-blessing"
    | "summon.entry-target"
    | "summon.rune.fire-defense-ignore"
    | "summon.rune.earth-kill-heal"
    | "equipment.last-stand"
    | "equipment.divine-rescue"
    | "tower.devout-revive"
    | "tower.catcher-mark"
    | "zhenmo.boss"
    | "star.boss"
    | "difu.life-death-judgment"
    | "lingxiao.thunder-tribulation"
    | "tower.bell-summon-flee"
    | "flee-trigger"
    | "flee-success-rate"
    | "flee-success"
    | "tower.rich-counterplot-pick"
    | "guixu.mutant-pick"
    | "summon-defeat-follow-up"
    | "spell-critical"
    | "physical-critical"
    | "set-cloud-pierce"
    | "physical-evasion"
    | "auto-protect"
    | "spell-evasion"
    | "set-trigger"
    | "set-ward"
    | "sect-secondary-status"
    | "rage-four-spirits-element"
    | "sect-multi-hit"
    | "sect-target-count"
    | "group-target"
    | "sect-follow-up-target"
    | "sect-extra-target"
    | "sect-status"
    | "skill-injury"
    | "set-healing"
    | "set-fortify"
    | "set-kaleidoscope"
    | "set-kaleidoscope-pick"
    | "set-mirror-flower-target"
    | "cleanse-status"
    | "cleanse-selection"
    | "status-replacement"
    | "frenzy-target"
    | "confused-target"
    | "wine-frenzy-duration"
    | "healing-redirect"
    | "element-absorb"
    | "equipment.meditation"
    | "trait.specialty-rounds"
    | "guaxiang.mana-free"
    | "guaxiang.abnormal-shorten"
    | "guaxiang.chase"
    | "guaxiang.buff-extend"
    | "equipment.energy-preservation"
    | "equipment.berserk-strike"
    | "equipment.spell-surge"
    | "equipment.block"
    | "equipment.follow-up"
    | "equipment.splash"
    | "equipment.knockback"
    | "equipment.spell-guard"
    | "equipment.healing-bloom"
    | "speed-roll"
    | "dungeon-ai-target"
    | "dungeon-confusion-count"
    | "dungeon-confusion-target"
    | "character-passive"
    | "star-burst"
    | `formation.${string}`
    | SummonSkillCheckId;
  readonly damageKind?: DamageKind;
  readonly hitIndex?: number;
}

/** Returns a deterministic roll in the inclusive-exclusive [0, 10_000) range. */
export type RandomSource = (context: RandomContext) => number;

export interface ResolveRoundOptions {
  random?: RandomSource;
  rules?: CombatRulesConfig;
  /** Read by the server when resolving the start of this round; used only for the day/night check of newly summoned units. */
  roundTime?: BattleTime;
  /** Summon entry snapshots with ownership confirmed by the server, indexed by character id. */
  calledSummons?: Record<string, UnitState>;
  /** Relief: in monster battles, the divine beast each character can send in directly, indexed by character id; omitted once used or when none. */
  reliefSummons?: Record<string, UnitState>;
  /** Summons each character has sent out in this battle; when given, the seven-summon cap is checked before resolution. */
  summonUses?: Readonly<Record<string, number>>;
  lifecycle?: import("../battle").BattleLifecycleHooks;
}

/** An empty heal with 0 amount should not be propped up by flat bonuses. */
export function amountIsPositive(basePower: number): boolean {
  return basePower > 0;
}

/** Nushou Star Burst: using Jianta or Fengkuang Lianji does not cancel Shoushen Futi. */
export function canUnitFleeWithStarTalent(battle: Battle, unit: BattleUnit): boolean {
  const state = unit.toState();
  if (!canUnitFlee(state)) return false;
  const owner = state.kind === "summon" && state.summonOwnerId !== undefined
    ? battle.findUnit(state.summonOwnerId) : undefined;
  return owner === undefined || !starTalentPhysicalRulesFor(owner.toState().starTalentIds ?? [], owner.toState().starTalentPageId)
    .some(rule => rule.nativeSkillId === 7901);
}

export function actionSkillId(collector: EventCollector, actionId: string, sourceId: UnitId): AbilityId | undefined {
  const action = collector.events.find(event => event.type === "ActionStarted" && event.actionId === actionId && event.actorId === sourceId);
  return action?.type === "ActionStarted" ? action.abilityId : undefined;
}

/**
 * Star-sky support nodes take only "number of friendly damage-dealer sects" as context input; this reuses the damage
 * resolver's sect deduplication so several units of the same sect are not counted twice.
 */
export function friendlyOutputSectCountFor(battle: Battle, side: SideId): number {
  return outputSectCount(battle.unitsOn(side));
}

/** Number of sects whose allied characters' actual path has one of the given roles, each sect counted once; a sect may have both damage and seal paths, so sect role alone cannot be used. */
function sectCountByPathRole(allies: readonly Pick<UnitState, "kind" | "sectId" | "pathId">[], roles: readonly string[]): number {
  return new Set(allies.flatMap(unit => (
    unit.kind === "hero" && roles.includes(getSectPath(unit.sectId, unit.pathId)?.role ?? "") ? [unit.sectId] : []
  ))).size;
}

export const spellSectCount = (allies: readonly Pick<UnitState, "kind" | "sectId" | "pathId">[]): number => sectCountByPathRole(allies, ["spell"]);

export const outputSectCount = (allies: readonly Pick<UnitState, "kind" | "sectId" | "pathId">[]): number => sectCountByPathRole(allies, ["physical", "spell"]);

export function createEventCollector(
  battle: Battle, phase = "",
  onHeroDowned?: (event: Extract<BattleEvent, { type: "HeroDowned" }>) => void,
): EventCollector {
  const earth: Partial<Record<SideId, { actorId: UnitId; level: number }>> = {};
  return createEngineEventCollector<BattleEventInput, BattleEvent>(battle.round, phase, {
    decorate(event) {
      if (event.type === "StatusApplied") {
        const target = battle.findUnit(event.targetId);
        // Direct status writers (items, sets and passives) share the unit's gate.
        const reason = target?.formationBlockReason(event.statusId, event.sourceId);
        if (reason) {
          Object.assign(event, { type: "StatusBlocked", reason });
          return;
        }
        const applied = target?.statuses.find(status => status.statusId === event.statusId
          && status.sourceSkillId === event.sourceSkillId && status.sourceId === event.sourceId);
        if (applied) event.dispellable = statusIsDispellable(applied);
      }
    },
    afterEmit(event, emit) {
      if (event.type === "FormationSkillActivated" && event.skillId === 611) earth[event.side] = event;
      if (event.type === "SummonCreated") {
        const pet = battle.getUnit(event.targetId);
        const cast = earth[pet.side];
        if (cast && pet.kind === "summon" && pet.isActive()) {
          const status = { statusId: "formationSkill", skillId: 611, sourceId: cast.actorId, sourceSkillId: "formation_skill_611",
            special: true, remainingRounds: 1, speedGapCapBps: formationSkillValues(cast.level).speedGapCapBps } as const;
          pet.applyStatusInstance(status);
          emit({ type: "StatusApplied", actionId: event.actionId, targetId: pet.id, sourceId: cast.actorId,
            statusId: status.statusId, sourceSkillId: status.sourceSkillId, remainingRounds: 1 });
        }
      }
      battle.lifecycle?.onEvent?.(battle, event, emit);
      if (event.type === "HeroDowned") onHeroDowned?.(event);
    },
  });
}

export interface PendingAction {
  order: RoundOrder;
  index: number;
  /** Tail order for actions resumed after a knockout suspension; normal orders go first, then the tail in resume-enqueue order. */
  resumedOrder?: number;
  /** Yunchou Weiwo: this action goes before every action that has not started yet. */
  forcedNext?: boolean;
  /** Tiance auto-action after the Yishou Weigong charge; still uses normal action ordering and resolution hooks. */
  isTianceGuardedRushAuto?: true;
  buildupBonusBps?: number;
  /** Original order skill when the action was switched because a required status was missing at round start, e.g. untransformed Siyao becomes Shoushen Futi. */
  fallbackFromAbilityId?: AbilityId;
  /** Second order added by Lingyue's moon-curse chain; added only once, never recursively. */
  isLingyueSecondOrder?: true;
  /** Entry extra action from dragon tripod Shunji / Shunfa, resolved at 80% damage. */
  isSoulEntryAction?: true;
  /** Locks the source of the status to consume at queue time, so the new status is not deleted by mistake after the second order refreshes it. */
  lingyueMoonChainSourceId?: UnitId;
  lingyueMoonChainSourceSkillId?: string;
  lingyueMoonChainPersistent?: boolean;
}

export function actionSkillLevel(actor: BattleUnit | undefined, ability: AbilityDefinition | undefined): number {
  return actor && ability?.id.startsWith("set_")
    ? getSetSkillLevel(actor.toState().setLoadout, actor.level) ?? unitSkillLevel(actor)
    : unitSkillLevel(actor ?? {}, ability?.id);
}

export function oppositeSide(side: BattleUnit["side"]): BattleUnit["side"] {
  return side === "ours" ? "enemy" : "ours";
}

export const WUMING_DEFEAT_EVENT_TYPES = new Set([
  "HeroDowned", "NascentSpiritDowned", "SystemDowned", "SummonGhosted", "SummonExited", "UnitExited",
]);
/** Alcohol statuses: cleansing special skills cannot remove them by default; only Qingjing Puti and Xiaoyao San (includeAlcohol) can. Madness is also a normal debuff, so it is not here. */
export const ALCOHOL_ONLY_STATUS_IDS: ReadonlySet<StatusInstance["statusId"]> = new Set(["wineResistance", "wineDefenseDown", "medicineDigestion"]);

/** Source recorded when the wind_guard Star Burst applies Huiming, so it is recognized together with Huiming from Qianren Xihun. */
export const WUMING_WIND_GUARD_HAOMING_SKILL_ID = "star-burst.wuming_gu/wind_guard";

/** Damage-boost and healing-reduction debuffs that Jianxia Huzhen removes and blocks. */
export const SWORD_ARRAY_BLOCKED_STATUS_IDS: ReadonlySet<StatusInstance["statusId"]> = new Set([
  "hunterMark",
  "defenseDown",
  "thunderShock",
  "chaosMark",
  "healingDown",
  "healingBlocked",
  "healingReversal",
  "lingeringMelody",
]);

export function characterOf(unit: BattleUnit): CharacterId | undefined {
  return unit instanceof HeroUnit ? unit.characterId : undefined;
}

/** Character traits belong only to character units; summons and enemy monsters have none. */
export function traitOf(unit: BattleUnit): NativeTraitEffects {
  return unit instanceof HeroUnit ? unit.traitEffects : nativeTraitEffects(undefined);
}

export { deterministicRoll } from "../battle-random";

export { clamp, readRoll } from "../../battle/rolls";

export type StarTalentDamageEvent = Extract<BattleEvent, { type: "DamageApplied" }>;

function hasDouturnStarTalent(unit: BattleUnit): boolean {
  return hasNativeStarTalent(unit, 9754)
    || hasNativeStarTalent(unit, 9767)
    || hasNativeStarTalent(unit, 9793)
    || hasNativeStarTalent(unit, 12206);
}

/** Consume only the school or talent version of Star Shift, once per action. */
export function consumeDouturnFirstAction(
  battle: Battle,
  collector: EventCollector,
  actionId: string | undefined,
  sourceId: UnitId,
  target: BattleUnit,
): boolean {
  if (actionId === undefined) return false;
  const source = battle.findUnit(sourceId);
  if (source === undefined || source.side === target.side || !target.isActive()) {
    return false;
  }
  const key = `${actionId}:${target.id}`;
  const blockedTargets = collector.douturnBlockedTargets ??= new Set<string>();
  if (blockedTargets.has(key)) return true;
  const immune = target.statuses.find((status) => (
    status.statusId === "firstAttackImmune"
      && (
        status.sourceSkillId === "star-talent.9754"
        || status.sourceSkillId?.endsWith("_1607")
        || status.sourceSkillId === "star-talent.9767"
        || status.sourceSkillId === "star-talent.9793"
        || status.sourceSkillId === "star-talent.12206"
      )
  ));
  if (!immune || !immune.sourceSkillId?.endsWith("_1607") && !hasDouturnStarTalent(target)) return false;
  const removed = target.removeStatuses((status) => (
    status.statusId === immune.statusId
      && status.sourceId === immune.sourceId
      && status.sourceSkillId === immune.sourceSkillId
  ), 1);
  if (removed.length === 0) return false;
  blockedTargets.add(key);
  collector.emit({
    type: "StatusRemoved",
    actionId,
    sourceId: immune.sourceId,
    targetId: target.id,
    statusId: immune.statusId,
    sourceSkillId: immune.sourceSkillId,
  });
  // Douzhuan Xingyi copies the enemy skill that was actually blocked, not the hit that triggered low-HP immunity.
  if (target instanceof HeroUnit) {
    const sourceAction = collector.events.find((event): event is Extract<BattleEvent, { type: "ActionStarted" }> => (
      event.type === "ActionStarted"
        && event.actionId === actionId
        && event.actorId === source.id
    ));
    if (sourceAction !== undefined && (!immune.sourceSkillId?.endsWith("_1607") ||
      /^(sect_|summon_|rage_|soul_|character_)/.test(sourceAction.abilityId))) {
      const sourceStats = source.effectiveStats();
      const targetStats = target.effectiveStats();
      // The native text gives no cap on copied attributes; WEGO setting caps it at target level x 20.
      const copiedPowerCap = Math.max(0, target.level * 20);
      target.rememberDouturnAbility(
        sourceAction.abilityId,
        battle.round + 2,
        Math.min(copiedPowerCap, Math.max(sourceStats.physicalAttack, targetStats.physicalAttack)),
        Math.min(copiedPowerCap, Math.max(sourceStats.magicAttack, targetStats.magicAttack)),
      );
    }
  }
  return true;
}
