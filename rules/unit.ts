import { treasureById } from "./treasures";
import { clearsRageOnKnockdown } from "./damage-rules";
import { MONSTER_RAGE_SKILL_COOLDOWN_ROUNDS, rageSkillHasCooldown } from "./rage-cost";
import { WAR_SOUL_TRUE_BODY_ABILITY } from "./spirits";
import { LIFE_BREATH_STAR_FORCE_MAX_STACKS, starTalentPhysicalRulesFor } from "./star-talent-physical";
import { hasSealStarSkill } from "./star-talent-seal";
import { starTalentEffectId, starTalentEnergyCost } from "./star-talents";
import { tamingDefenseBonus } from "./beast-taming";
import { applyTransformationSkillStats } from "./transformation-cards";
import { equipmentPassiveRuntime } from "./equipment-passives";
import {
  normalizeCultivationLevels,
  type CultivationLevels,
} from "./world/cultivation";
import type {
  AbilityDefinition,
  AbilityEffect,
  AbilityId,
  ActionRestriction,
  ActionSkipReason,
  BaseStats,
  BattleTime,
  CharacterId,
  DamageTag,
  NascentSpiritUnitState,
  SoulStatusId,
  StatusInstance,
  SummonTrait,
  SystemUnitState,
  HeroUnitState,
  SummonUnitState,
  TowerMechanicId,
  GuixuAffixId,
  UnitSkill,
  UnitId,
  UnitKind,
  UnitState,
  UnitStateBase,
  BattleState,
  TeamModifiers,
} from "./types";
import {
  consumeInventorySlot,
  getInventoryItem,
  type InventoryItemDefinition,
  type InventorySlot,
} from "./inventory";
import { deterministicRoll } from "./battle-random";
import { BASIS_POINTS, DEFAULT_CRITICAL_MULTIPLIER_BPS, DEFAULT_DIVINE_BLESSING_CHANCE_BPS, PVP_ENTRY_ENERGY } from "./rules";
import {
  NORMAL_STATUS_KIND_LIMIT, normalStatusKind, specialStatusFamily, statusIsSpecial, statusPolarity,
} from "./status-classes";
import { getSetEnergyCap, getSetEntryEnergy, type SetEffect } from "./sets";
import {
  HUNTER_MARK_DAMAGE_TAKEN_BONUS_BPS,
  HUNTER_MARK_HEALING_PENALTY_BPS,
  LINGSHA_LOW_HP_SPEED_BONUS_BPS,
  LINGSHA_LOW_HP_THRESHOLD_BPS,
  SWORD_ARRAY_DAMAGE_REDUCTION_BPS,
  XIA_FURY_BONUS_BPS,
  XIAOYAO_DODGE_BONUS_BPS,
} from "./character-skills";
import { hasNativeTrait, nativeTraitEffects, type NativeTraitEffects } from "./native-character-traits";
import { isRageAbilityId, isWholeBattleRageStatus } from "./rage-abilities";
import { getAbility } from "./abilities";
import { meetsAbilitySkillLevel } from "./skill-level";

/** Ordinary action checks shared by battle resolution and the arena reference. */
export function blockedBySeal(ability: AbilityDefinition, restriction: ActionRestriction): boolean {
  if (ability.tags.includes("item") || ability.id === "defend") return false;
  if (restriction === "all") return true;
  if (["protect", "callSummon", "callNascentSpirit", "flee", "set_calm_focus", "set_dispel_fangcun"].includes(ability.id)) return false;
  const isRageAbility = isRageAbilityId(ability.id)
    || (ability.tags.includes("rage") && ability.sectId === undefined);
  const physicalLike = !isRageAbility && ability.tags.includes("physical");
  const spellLike = !isRageAbility && (
    ability.tags.includes("spell")
    || !ability.tags.includes("physical") && (
      ability.tags.includes("control")
      || ability.tags.includes("support")
      || ability.tags.includes("character")
      || ability.sectId !== undefined
    )
  );
  return restriction === "physicalAndSpell" && !isRageAbility
    || restriction === "skills" && !isRageAbility && ability.id !== "basicAttack"
    || restriction === "spell" && spellLike
    || restriction === "physical" && physicalLike
    || restriction === "rage" && isRageAbility;
}

export function sealedForAction(statuses: readonly StatusInstance[], ability: AbilityDefinition, round = Number.POSITIVE_INFINITY): boolean {
  if (ability.nativeSkillId === 1613 || ability.nativeSkillId === 29004) return false;
  return statuses.some(status =>
    status.statusId === "itemSealed" && ability.tags.includes("item")
    || status.statusId === "soulGrudge" && status.activeFromRound !== undefined
      && status.activeFromRound <= round && blockedBySeal(ability, "skills")
    || status.statusId === "sealed" && (blockedBySeal(ability, status.restriction ?? "spell")
      || ability.id === "flee" && status.sourceSkillId?.endsWith("_heaven_net")));
}

export interface DefeatContext {
  readonly sourceId: UnitId;
  readonly actionId?: string;
  readonly damageTags: readonly DamageTag[];
  readonly divineBlessingRollBps?: number;
  readonly divineBlessingChanceBps?: number;
  readonly lethalReviveHp?: number;
}

export const DIVINE_BLESSING_CHANCE_BPS = DEFAULT_DIVINE_BLESSING_CHANCE_BPS;

/** Night Shadow (yeying) only allows these three native Ambush (anxi) skills; it does not extend to other skills that need stealth. */
const TIANMO_NIGHT_SHADOW_SKILLS: ReadonlySet<AbilityId> = new Set([
  "sect_tianmo_li_shadow_strike_shadow_backstab",
  "sect_tianmo_li_shadow_strike_shadow_fan",
  "sect_tianmo_li_swift_seal_dark_cut",
]);

export type DefeatTransition =
  | { type: "downed" }
  | { type: "ghost"; reviveRoundsRemaining: number }
  | { type: "revived"; hpAfter: number }
  | { type: "exited"; corpseRemoved?: true };

export type LifecycleTransition =
  | { type: "ghost-tick"; reviveRoundsRemaining: number }
  | { type: "revived"; hpAfter: number };

export interface LifeState {
  condition: UnitState["condition"];
  reviveRoundsRemaining?: number;
}

export interface DefeatPolicy {
  onLethalDamage: (context: DefeatContext) => DefeatTransition;
  onRoundEnd: (state: LifeState) => LifecycleTransition | null;
  countsAsDefeated: (condition: LifeState["condition"]) => boolean;
}

class DownedDefeatPolicy implements DefeatPolicy {
  onLethalDamage(context: DefeatContext): DefeatTransition {
    return context.lethalReviveHp === undefined
      ? { type: "downed" }
      : { type: "revived", hpAfter: Math.max(1, context.lethalReviveHp) };
  }

  onRoundEnd(): LifecycleTransition | null {
    return null;
  }

  countsAsDefeated(condition: LifeState["condition"]): boolean {
    return condition === "downed" || condition === "exited";
  }
}

class ExitedDefeatPolicy implements DefeatPolicy {
  onLethalDamage(): DefeatTransition {
    return { type: "exited" };
  }

  onRoundEnd(): LifecycleTransition | null {
    return null;
  }

  countsAsDefeated(condition: LifeState["condition"]): boolean {
    return condition === "exited" || condition === "downed";
  }
}

/** Unyielding summon: on a lethal hit, Unyielding leaves it at 1 HP (survival HP); once its uses run out it leaves the field directly under the summon rules instead of falling down. */
class UnyieldingSummonDefeatPolicy implements DefeatPolicy {
  onLethalDamage(context: DefeatContext): DefeatTransition {
    return context.lethalReviveHp === undefined
      ? { type: "exited" }
      : { type: "revived", hpAfter: Math.max(1, context.lethalReviveHp) };
  }

  onRoundEnd(): LifecycleTransition | null {
    return null;
  }

  countsAsDefeated(condition: LifeState["condition"]): boolean {
    return condition === "exited" || condition === "ghost";
  }
}

class DivineBlessingDefeatPolicy implements DefeatPolicy {
  private static readonly triggerChanceBps = DIVINE_BLESSING_CHANCE_BPS;

  constructor(private readonly reviveHp: number) {}

  onLethalDamage(context: DefeatContext): DefeatTransition {
    if (context.damageTags.includes("judgment")) {
      return { type: "exited" };
    }

    return context.divineBlessingRollBps !== undefined
      && context.divineBlessingRollBps < (context.divineBlessingChanceBps ?? DivineBlessingDefeatPolicy.triggerChanceBps)
      ? { type: "revived", hpAfter: this.reviveHp }
      : { type: "exited" };
  }

  onRoundEnd(): LifecycleTransition | null {
    return null;
  }

  countsAsDefeated(condition: LifeState["condition"]): boolean {
    return condition === "exited";
  }
}

const GHOST_REVIVE_ROUNDS = 5;

class GhostReviveDefeatPolicy implements DefeatPolicy {
  constructor(private readonly reviveHp: number, private readonly reviveRounds = GHOST_REVIVE_ROUNDS) {}

  onLethalDamage(context: DefeatContext): DefeatTransition {
    if (context.damageTags.includes("ghost-bane")) {
      return { type: "exited" };
    }

    return {
      type: "ghost",
      reviveRoundsRemaining: this.reviveRounds,
    };
  }

  onRoundEnd(state: LifeState): LifecycleTransition | null {
    if (state.condition !== "ghost") {
      return null;
    }

    const remaining = Math.max(0, (state.reviveRoundsRemaining ?? 0) - 1);
    return remaining === 0
      ? { type: "revived", hpAfter: this.reviveHp }
      : { type: "ghost-tick", reviveRoundsRemaining: remaining };
  }

  countsAsDefeated(condition: LifeState["condition"]): boolean {
    return condition === "ghost" || condition === "exited";
  }
}

/** Skills that a star talent swaps in and that carry their own energy cost: learning the talent adds one energy pool for that skill. Zidian's three-hit Hui Tian Mie Di is replaced by Rage Thunder Slash. */
const STAR_TALENT_ENERGY_SKILLS: Record<number, AbilityId> = { 8979: "star_tianwei_rage_thunder_slash" };

/** One charge per skill, also used for PvE entry. Sets use their own pool. */
export function skillEnergyCaps(abilityIds: readonly AbilityId[] | undefined, starTalentIds?: readonly number[], warSoulTrueBody = false): Record<AbilityId, number> {
  const talentSkills = (starTalentIds ?? []).flatMap((talentId) => STAR_TALENT_ENERGY_SKILLS[starTalentEffectId(talentId)] ?? []);
  // The war soul form uses the same entry and recovery rules as other energy skills.
  const warSoul: AbilityId[] = warSoulTrueBody ? [WAR_SOUL_TRUE_BODY_ABILITY] : [];
  return Object.fromEntries([...new Set([...(abilityIds ?? []), ...talentSkills, ...warSoul])].flatMap((abilityId) => {
    const cost = abilityId.startsWith("set_") ? 0
      : starTalentEnergyCost(abilityId, starTalentIds) ?? getAbility(abilityId)?.energyCost ?? 0;
    return cost > 0 ? [[abilityId, cost]] : [];
  }));
}

/** Energy cap of each energy-using skill on a unit: cost times available uses (default 1). */
function skillEnergyLimits(abilityIds: readonly AbilityId[] | undefined, starTalentIds?: readonly number[], warSoulTrueBody = false): Record<AbilityId, number> {
  return Object.fromEntries(Object.entries(skillEnergyCaps(abilityIds, starTalentIds, warSoulTrueBody))
    .map(([abilityId, cost]) => [abilityId, cost * Math.max(1, getAbility(abilityId)?.energyCharges ?? 1)]));
}

/** Options for restoring MP or gaining rage: `allowInactive` allows restoring a unit that is down, a ghost, or removed. */
export interface ResourceRestoreOptions {
  allowInactive?: boolean;
}

/**
 * Rage mode of a unit: normal gains and spends normally; locked stays at the cap (system monsters) and never changes;
 * none has no rage at all (player summons), always 0 and never changes.
 */
export type RageMode = "normal" | "locked" | "none";

/**
 * Rage rules depend only on battle mode, side and unit kind:
 * outside player battles the enemy side is always locked at the cap, enemy summons included; summons otherwise have no rage; all other units are normal.
 */
/** Entry energy follows the PvP rule for every side except PvE monsters (project rule, user decision 2027-01-01). */
export function entryEnergyMode(mode: BattleState["mode"], side: UnitState["side"]): BattleState["mode"] {
  return mode === "pve" && side === "enemy" ? "pve" : "pvp";
}

export function rageModeFor(mode: BattleState["mode"], side: UnitState["side"], kind: UnitKind): RageMode {
  if (mode === "pve" && side === "enemy") return "locked";
  if (kind === "summon") return "none";
  return "normal";
}

class ResourcePool {
  private static readonly maxRage = 150;
  private currentHp: number;
  private currentInjury: number;
  private currentMp: number;
  private currentRage: number;

  constructor(
    private readonly maxHp: number,
    private readonly maxMp: number,
    hp: number,
    mp: number,
    rage: number,
    injury = 0,
    readonly rageMode: RageMode = "normal",
    /** MP lock for system monsters: skills count as affordable and cost nothing; MP restore and MP damage leave the current value unchanged, and it is not clamped to maxMp. */
    private readonly mpLocked = false,
  ) {
    this.currentInjury = clamp(injury, 0, maxHp);
    this.currentHp = clamp(hp, 0, maxHp - this.currentInjury);
    this.currentMp = mpLocked ? maxMp : clamp(mp, 0, maxMp);
    this.currentRage = rageMode === "locked" ? ResourcePool.maxRage : rageMode === "none" ? 0 : clamp(rage, 0, ResourcePool.maxRage);
  }

  get hp(): number {
    return this.currentHp;
  }

  get injury(): number {
    return this.currentInjury;
  }

  /** Current HP cap: the HP that can be restored, lowered by injury. */
  private get hpCap(): number {
    return this.maxHp - this.currentInjury;
  }

  get mp(): number {
    return this.currentMp;
  }

  get rage(): number {
    return this.currentRage;
  }

  damage(amount: number): ResourceChange {
    const before = this.currentHp;
    this.currentHp = clamp(before - Math.max(0, amount), 0, this.maxHp);
    return { before, after: this.currentHp };
  }

  /** Swaps such as Yihun Dafa need to set the value directly; it is still clamped to each resource's cap. */
  setValue(field: "hp" | "mp", value: number): ResourceChange {
    if (field === "hp") {
      const before = this.currentHp;
      this.currentHp = clamp(value, 0, this.hpCap);
      return { before, after: this.currentHp };
    }
    const before = this.currentMp;
    if (!this.mpLocked) this.currentMp = clamp(value, 0, this.maxMp);
    return { before, after: this.currentMp };
  }

  heal(amount: number): ResourceChange {
    const before = this.currentHp;
    this.currentHp = clamp(before + Math.max(0, amount), 0, Math.max(before, this.hpCap));
    return { before, after: this.currentHp };
  }

  spendMp(amount: number): ResourceChange {
    const before = this.currentMp;
    if (!this.mpLocked) this.currentMp = clamp(before - Math.max(0, amount), 0, this.maxMp);
    return { before, after: this.currentMp };
  }

  restoreMp(amount: number): ResourceChange {
    const before = this.currentMp;
    if (!this.mpLocked) this.currentMp = clamp(before + Math.max(0, amount), 0, this.maxMp);
    return { before, after: this.currentMp };
  }

  spendRage(amount: number): ResourceChange {
    const before = this.currentRage;
    if (this.rageMode === "normal") this.currentRage = Math.max(0, before - Math.max(0, amount));
    return { before, after: this.currentRage };
  }

  /** The 150 of locked rage is only a lock marker, not stored rage; it is cleared when the unit changes side. */
  clearLockedRage(): void {
    if (this.rageMode === "locked") this.currentRage = 0;
  }

  restoreRage(amount: number): ResourceChange {
    const before = this.currentRage;
    if (this.rageMode === "normal") this.currentRage = clamp(before + Math.max(0, amount), 0, ResourcePool.maxRage);
    return { before, after: this.currentRage };
  }

  /** Revival and similar effects set HP directly: if injury leaves no room for the revival HP, injury is first reduced just enough to fit it. */
  restoreHp(amount: number): void {
    const hp = clamp(amount, 0, this.maxHp);
    this.currentInjury = Math.min(this.currentInjury, this.maxHp - hp);
    this.currentHp = hp;
  }

  addInjury(amount: number): ResourceChange {
    const before = this.currentInjury;
    this.currentInjury = clamp(before + Math.max(0, amount), 0, this.maxHp);
    this.currentHp = Math.min(this.currentHp, this.hpCap);
    return { before, after: this.currentInjury };
  }

  restoreInjury(amount: number): ResourceChange {
    const before = this.currentInjury;
    this.currentInjury = clamp(before - Math.max(0, amount), 0, this.maxHp);
    return { before, after: this.currentInjury };
  }
}

export interface ResourceChange {
  before: number;
  after: number;
}

/** Seal resistance bonus of Lingxin Pill (not published natively; WEGO setting, same tier as set seal resistance). */
const SEAL_GUARD_RESISTANCE_BPS = 1_500;

const MAGIC_POISON_MAX_STACKS = 3;
const STAR_BURST_MAX = 100;

class StatusBook {
  private entries: StatusInstance[];

  constructor(statuses: readonly StatusInstance[]) {
    this.entries = statuses.map(cloneStatus);
  }

  get all(): StatusInstance[] {
    return this.entries.map(cloneStatus);
  }

  has(statusId: StatusInstance["statusId"]): boolean {
    return this.entries.some((status) => status.statusId === statusId);
  }

  resetRoundTriggers(): void {
    this.entries = this.entries.map((status) => (
      status.statusId === "fearOnFirstHit" || status.statusId === "swordGuardian"
        ? { ...status, triggeredThisRound: false }
        : status
    ));
  }

  consumeFirstHitFear(): boolean {
    const index = this.entries.findIndex((status) => (
      status.statusId === "fearOnFirstHit" && !status.triggeredThisRound
    ));
    if (index < 0) {
      return false;
    }

    this.entries = this.entries.map((status, statusIndex) => (
      statusIndex === index && status.statusId === "fearOnFirstHit"
        ? { ...status, triggeredThisRound: true }
        : status
    ));
    return true;
  }

  markFearOnHit(): void {
    this.entries = this.entries.map((status) => (
      status.statusId === "fearOnFirstHit"
        ? { ...status, triggeredThisRound: true }
        : status
    ));
  }

  consumeHealingReversal(): boolean {
    const index = this.entries.findIndex((status) => (
      status.statusId === "healingReversal" && !status.triggeredThisRound
    ));
    if (index < 0) {
      return false;
    }

    this.entries = this.entries.map((status, statusIndex) => (
      statusIndex === index && status.statusId === "healingReversal"
        ? { ...status, triggeredThisRound: true }
        : status
    ));
    return true;
  }

  consumeSwordGuardian(): boolean {
    const index = this.entries.findIndex((status) => (
      status.statusId === "swordGuardian" && !status.triggeredThisRound
    ));
    if (index < 0) {
      return false;
    }

    this.entries = this.entries.map((status, statusIndex) => (
      statusIndex === index && status.statusId === "swordGuardian"
        ? { ...status, triggeredThisRound: true }
        : status
    ));
    return true;
  }

  consumeSwordSpirit(round: number): boolean {
    const index = this.entries.findIndex((status) => (
      status.statusId === "swordGuardian"
        && status.availableOnRound !== undefined
        && round >= status.availableOnRound
    ));
    if (index < 0) {
      return false;
    }

    this.entries = this.entries.map((status, statusIndex) => (
      statusIndex === index && status.statusId === "swordGuardian"
        ? { ...status, availableOnRound: round + 2 }
        : status
    ));
    return true;
  }

  /** When a new kind of normal status arrives and four kinds of that class are already present, one of them is removed at random. */
  apply(status: StatusInstance, random: () => number): StatusInstance[] {
    const evicted = this.makeRoomForNormalKind(status, random);
    this.write(status);
    return evicted;
  }

  private makeRoomForNormalKind(status: StatusInstance, random: () => number): StatusInstance[] {
    const incoming = normalStatusKind(status);
    if (incoming === undefined) return [];
    const keys = [...new Set(this.entries.flatMap((current) => {
      const kind = normalStatusKind(current);
      return kind?.polarity === incoming.polarity ? [kind.key] : [];
    }))];
    if (keys.includes(incoming.key) || keys.length < NORMAL_STATUS_KIND_LIMIT) return [];
    const selectedKey = keys[Math.floor(random() * keys.length)];
    return this.remove((current) => normalStatusKind(current)?.key === selectedKey);
  }

  private write(status: StatusInstance): void {
    // setRegeneration stacks: each use keeps its own layer, which restores HP and grants rage on expiry independently.
    if (status.statusId === "setRegeneration") {
      this.entries = [...this.entries, cloneStatus(status)];
      return;
    }
    if (status.statusId === "thunderSoul" || status.statusId === "flameSoul") {
      const existing = this.entries.find(
        (current): current is Extract<StatusInstance, { statusId: "thunderSoul" | "flameSoul" }> => (
          current.statusId === status.statusId && current.sourceId === status.sourceId
        ),
      );
      const nextStatus: StatusInstance = existing
        ? {
            ...status,
            maxStacks: Math.max(1, existing.maxStacks ?? 3, status.maxStacks ?? 3),
            stacks: Math.min(
              Math.max(1, existing.maxStacks ?? 3, status.maxStacks ?? 3),
              existing.stacks + status.stacks,
            ),
          }
        : {
            ...status,
            maxStacks: Math.max(1, status.maxStacks ?? 3),
            stacks: Math.min(Math.max(1, status.maxStacks ?? 3), status.stacks),
          };
      this.entries = [
        ...this.entries.filter((current) => !(
          current.statusId === status.statusId && current.sourceId === status.sourceId
        )),
        cloneStatus(nextStatus),
      ];
      return;
    }

    if (status.statusId === "lifeBreath") {
      const existing = this.entries.find(
        (current): current is Extract<StatusInstance, { statusId: "lifeBreath" }> => (
          current.statusId === "lifeBreath" && current.sourceId === status.sourceId
        ),
      );
      const nextStatus: StatusInstance = existing
        ? {
            ...status,
            stacks: Math.min(3, existing.stacks + status.stacks),
            remainingRounds: Math.max(existing.remainingRounds, status.remainingRounds),
          }
        : status;
      this.entries = [
        ...this.entries.filter((current) => !(
          current.statusId === status.statusId && current.sourceId === status.sourceId
        )),
        cloneStatus(nextStatus),
      ];
      return;
    }

    if (status.statusId === "spellMarked" && status.stacks !== undefined) {
      const existing = this.entries.find(
        (current): current is Extract<StatusInstance, { statusId: "spellMarked" }> => (
          current.statusId === "spellMarked" && current.sourceId === status.sourceId
        ),
      );
      const nextStatus: StatusInstance = {
        ...status,
        stacks: existing === undefined
          ? Math.max(1, status.stacks)
          : Math.max(1, (existing.stacks ?? 1) + Math.max(1, status.stacks)),
        remainingRounds: Math.max(existing?.remainingRounds ?? 0, status.remainingRounds),
        damageTakenThisRound: existing?.damageTakenThisRound ?? status.damageTakenThisRound,
      };
      this.entries = [
        ...this.entries.filter((current) => !(
          current.statusId === "spellMarked" && current.sourceId === status.sourceId
        )),
        cloneStatus(nextStatus),
      ];
      return;
    }

    if (status.statusId === "poison") {
      const existing = this.entries.find(
        (current): current is Extract<StatusInstance, { statusId: "poison" }> => (
          current.statusId === "poison" && (current.poisonKind ?? "summon") === (status.poisonKind ?? "summon")
        ),
      );
      const nextStatus: StatusInstance = existing && status.poisonKind === "magic"
        ? { ...status, stacks: Math.min(MAGIC_POISON_MAX_STACKS, (existing.stacks ?? 1) + 1) }
        : status;
      this.entries = [
        ...this.entries.filter((current) => current !== existing),
        cloneStatus(nextStatus),
      ];
      return;
    }

    // Normal statuses are told apart by the applying skill, so same-class effects from different skills coexist; a special status keeps only one per class (whether it may overwrite is decided by strength at the apply entry);
    // internal mechanics still keep only one per status id.
    const incomingKind = normalStatusKind(status);
    const incomingSpecial = statusPolarity(status.statusId) !== "internal" && statusIsSpecial(status);
    const sameIdentity = (current: StatusInstance): boolean => {
      if (current.statusId !== status.statusId) return false;
      if (incomingKind !== undefined) return normalStatusKind(current)?.key === incomingKind.key;
      if (incomingSpecial) {
        return statusIsSpecial(current) && specialStatusFamily(current) === specialStatusFamily(status);
      }
      return true;
    };
    this.entries = [
      ...this.entries.filter((current) => !sameIdentity(current)),
      cloneStatus(status),
    ];
  }

  remove(
    predicate: (status: StatusInstance) => boolean,
    maximumStatuses = Number.MAX_SAFE_INTEGER,
  ): StatusInstance[] {
    const removed: StatusInstance[] = [];
    const nextStatuses: StatusInstance[] = [];

    for (const status of this.entries) {
      if (removed.length < maximumStatuses && predicate(status)) {
        removed.push(cloneStatus(status));
      } else {
        nextStatuses.push(status);
      }
    }

    this.entries = nextStatuses;
    return removed;
  }

  consumeSetRageDiscount(): Extract<StatusInstance, { statusId: "setRageDiscount" }> | null {
    const current = this.entries.find(
      (status): status is Extract<StatusInstance, { statusId: "setRageDiscount" }> => (
        status.statusId === "setRageDiscount" && !status.used
      ),
    );
    if (!current) {
      return null;
    }
    this.entries = this.entries.map((status) => (
      status.statusId === "setRageDiscount" && status.sourceId === current.sourceId
        ? { ...status, used: true }
        : status
    ));
    return { ...current, used: true };
  }

  recordSpellMarkDamage(amount: number, damageKind: "physical" | "magic"): void {
    if (damageKind !== "magic") {
      return;
    }

    const isSealed = this.entries.some((status) => status.statusId === "sealed");
    this.entries = this.entries.map((status) => status.statusId === "spellMarked"
      && (!status.onlyWhileSealed || isSealed)
      ? { ...status, damageTakenThisRound: status.damageTakenThisRound + Math.max(0, amount) }
      : status);
  }

  takeSpellMarkTriggers(): Array<{ sourceId: UnitId; damage: number }> {
    const triggers = this.entries
      .filter((status): status is Extract<StatusInstance, { statusId: "spellMarked" }> => (
        status.statusId === "spellMarked" && status.damageTakenThisRound > 0
      ))
      .map((status) => ({
        sourceId: status.sourceId,
        damage: status.damageRatioBps > 0
          ? Math.max(1, Math.floor(status.damageTakenThisRound * status.damageRatioBps / 10_000))
          : status.damage,
        stacks: status.stacks ?? 1,
      }));
    if (triggers.length === 0) {
      return triggers;
    }

    this.entries = this.entries.map((status) => status.statusId === "spellMarked"
      ? { ...status, damageTakenThisRound: 0 }
      : status);
    return triggers.flatMap((trigger) => Array.from({ length: trigger.stacks }, () => ({
      sourceId: trigger.sourceId,
      damage: trigger.damage,
    })));
  }

  absorbShield(amount: number): { absorbed: number; remaining: number } {
    const shield = this.entries.find(
      (status): status is Extract<StatusInstance, { statusId: "shield" }> => status.statusId === "shield",
    );
    if (!shield || amount <= 0) {
      return { absorbed: 0, remaining: shield?.amount ?? 0 };
    }

    const absorbed = Math.min(amount, shield.amount);
    const remaining = shield.amount - absorbed;
    if (remaining <= 0) this.entries = this.entries.filter(status => status !== shield);
    else shield.amount = remaining;
    return { absorbed, remaining: Math.max(0, remaining) };
  }

  tick(): StatusInstance[] {
    const expired: StatusInstance[] = [];
    const nextStatuses: StatusInstance[] = [];

    for (let status of this.entries) {
      if (status.statusId === "guiguTanlang" || status.statusId === "guiguPojun"
        || status.statusId === "guiguQisha" || status.statusId === "guiguStarEnergy") {
        nextStatuses.push(status);
        continue;
      }
      if ((status.statusId === "setRegeneration" || status.statusId === "stealthed") && status.pendingStart) {
        nextStatuses.push({ ...status, pendingStart: false });
        continue;
      }
      if (status.statusId === "shield" && status.sourceSkillId === "summon_ink_conservation") {
        status = { ...status, amount: Math.floor(status.amount / 2) };
      }
      const remainingRounds = isWholeBattleRageStatus(status.sourceSkillId, status.remainingRounds)
        ? status.remainingRounds : status.remainingRounds - 1;
      if (remainingRounds <= 0) {
        expired.push(status);
        continue;
      }

      if ((status.statusId === "defenseDown" || status.statusId === "attackDown") && status.amountAfterFirstRound !== undefined) {
        const { amountAfterFirstRound, ...ordinary } = status;
        nextStatuses.push({ ...ordinary, amount: amountAfterFirstRound, remainingRounds });
      } else {
        nextStatuses.push({ ...status, remainingRounds });
      }
    }

    this.entries = nextStatuses;
    return expired;
  }
}

class AttributeSheet {
  constructor(private readonly base: BaseStats) {}

  get snapshot(): BaseStats {
    return { ...this.base };
  }

  effective(statuses: readonly StatusInstance[], speedRollBps = 0, disableFlight = false): BaseStats {
    const transformationModifiers = statuses.reduce<Partial<BaseStats>>((modifiers, status) => {
      if (status.statusId !== "transformation" || statuses.some(entry => entry.statusId === "transformationRevealed")) {
        return modifiers;
      }
      for (const [key, value] of Object.entries(status.statModifiers) as Array<[keyof BaseStats, number | undefined]>) {
        if (value !== undefined) {
          modifiers[key] = (modifiers[key] ?? 0) + value;
        }
      }
      return modifiers;
    }, {});
    const physicalAttackBonus = attackModifier(statuses, "physical", "attackUp", this.base.physicalAttack);
    const physicalAttackPenalty = attackModifier(statuses, "physical", "attackDown", this.base.physicalAttack)
      + soulStatusAmount(statuses, "soulForceBreak", this.base.physicalAttack);
    const magicAttackBonus = attackModifier(statuses, "magic", "attackUp", this.base.magicAttack);
    const magicAttackPenalty = attackModifier(statuses, "magic", "attackDown", this.base.magicAttack)
      + soulStatusAmount(statuses, "soulSpiritSlash", this.base.magicAttack);
    const beastFormPhysicalAttackBonusBps = statuses.reduce(
      (total, status) => status.statusId === "beastForm" ? total + (status.physicalAttackBonusBps ?? 0) : total,
      0,
    );
    const dragonEmergencePhysicalAttackBonusBps = statuses.reduce(
      (total, status) => status.statusId === "setDragonEmergence" ? total + status.physicalAttackBonusBps : total,
      0,
    );
    const physicalDefenseBonus = defenseModifier(statuses, "physical", "defenseUp", this.base.physicalDefense);
    const wineDefensePenalty = statuses.reduce(
      (total, status) => status.statusId === "wineDefenseDown" ? total + status.amount : total,
      0,
    );
    const physicalDefensePenalty = defenseModifier(statuses, "physical", "defenseDown", this.base.physicalDefense)
      + defenseModifier(statuses, "physical", "thunderShock", this.base.physicalDefense) + wineDefensePenalty
      + soulStatusAmount(statuses, "soulBreakShield", this.base.physicalDefense);
    const magicDefenseBonus = defenseModifier(statuses, "magic", "defenseUp", this.base.magicDefense);
    const lingXingMagicDefenseBonus = statuses.reduce(
      (total, status) => status.statusId === "lingXing" ? total + status.magicDefenseBonus : total,
      0,
    );
    const magicDefensePenalty = defenseModifier(statuses, "magic", "defenseDown", this.base.magicDefense)
      + defenseModifier(statuses, "magic", "chaosMark", this.base.magicDefense) + wineDefensePenalty
      + soulStatusAmount(statuses, "soulBreakMagic", this.base.magicDefense);
    const speedBonus = statuses.reduce(
      (total, status) => status.statusId === "speedUp" ? total + status.amount
        : status.statusId === "warSoulTrueBody" && status.attribute === "agility"
          ? total + Math.floor(this.base.speed * status.amountBps / 10_000) : total,
      0,
    );
    const speedPenalty = statuses.reduce(
      (total, status) => status.statusId === "speedDown" ? total + status.amount : total,
      0,
    );
    const healingReceivedBps = (this.base.healingReceivedBps ?? 0)
      + statuses.reduce((total, status) => status.statusId === "guiguRecovery" ? total + status.healingReceivedBps
        : status.statusId === "warSoulTrueBody" && status.attribute === "vitality" ? total + status.amountBps : total, 0)
      - statuses.reduce(
      (total, status) => status.statusId === "healingDown"
        ? total + Math.round(status.healingReceivedReductionRatio * 10_000)
        : status.statusId === "hunterMark"
          ? total + status.healingReceivedPenaltyBps
          : total,
      0,
    );
    // The entry speed variance applies to panel speed; speed up and slow statuses stack on top of it.
    const baseSpeed = this.base.speed - (disableFlight ? this.base.flightSpeedBonus ?? 0 : 0);
    const rolledSpeed = speedRollBps === 0
      ? baseSpeed
      : Math.floor(baseSpeed * (10_000 + speedRollBps) / 10_000);

    // Clear Mirror (mingjing feitai): the holder's spells cannot be absorbed and gain a magic attack bonus.
    const clearMirrorBonusBps = statuses.reduce(
      (total, status) => status.statusId === "clearMirror" ? total + status.magicAttackBonusBps : total,
      0,
    );
    const spiritGatheringBonusBps = statuses.reduce(
      (total, status) => status.statusId === "setSpiritGathering" ? total + status.magicStatBonusBps : total,
      0,
    );
    const celestialBarrierMagicDefenseBonusBps = statuses.reduce(
      (total, status) => status.statusId === "setCelestialBarrier" ? total + status.magicDefenseBonusBps : total,
      0,
    );
    const celestialBarrierSealResistanceBps = statuses.reduce(
      (total, status) => status.statusId === "setCelestialBarrier"
        || status.statusId === "sealWard"
        || status.statusId === "windLin" ? total + status.sealResistanceBps : total,
      0,
    );
    const swordIntentCriticalChanceBps = statuses.reduce(
      (total, status) => status.statusId === "swordIntent" ? total + status.criticalChanceBonusBps : total,
      0,
    );
    const swordIntentCriticalDamageBps = statuses.reduce(
      (total, status) => status.statusId === "swordIntent" ? total + status.criticalDamageBonusBps : total,
      0,
    );
    const silkwormCocoonPhysicalDefenseBonusBps = statuses.reduce(
      (total, status) => status.statusId === "setSilkwormCocoon" ? total + status.physicalDefenseBonusBps : total,
      0,
    );
    const silkwormCocoonSealResistanceBps = statuses.reduce(
      (total, status) => status.statusId === "setSilkwormCocoon" ? total + status.sealResistanceBps : total,
      0,
    );

    const resilience = statuses.find((status): status is Extract<StatusInstance, { statusId: "setResilience" }> => (
      status.statusId === "setResilience"
    ));
    const rainMultiplier = statuses.some(status => status.statusId === "rainAbundance") ? 1.3 : 1;
    const physicalDefense = Math.floor(Math.max(0, this.base.physicalDefense + physicalDefenseBonus - physicalDefensePenalty) * rainMultiplier);
    const magicDefense = Math.floor(Math.max(0, this.base.magicDefense + magicDefenseBonus - magicDefensePenalty) * rainMultiplier)
      + lingXingMagicDefenseBonus;
    const physicalDefenseAfterModifiers = resilience
      ? Math.floor(physicalDefense * (10_000 + resilience.defenseBonusBps) / 10_000) + (transformationModifiers.physicalDefense ?? 0)
      : physicalDefense + (transformationModifiers.physicalDefense ?? 0);
    const magicDefenseAfterModifiers = resilience
      ? Math.floor(magicDefense * (10_000 + resilience.defenseBonusBps) / 10_000) + (transformationModifiers.magicDefense ?? 0)
      : magicDefense + (transformationModifiers.magicDefense ?? 0);
    const sealGuardResistanceBps = statuses.some(status => status.statusId === "sealGuard") ? SEAL_GUARD_RESISTANCE_BPS : 0;
    const sealWeaknessBps = statuses.reduce((total, status) => status.statusId === "sealWeakness" ? total + status.amountBps : total, 0);
    const totalSealResistanceBonusBps = celestialBarrierSealResistanceBps + silkwormCocoonSealResistanceBps + sealGuardResistanceBps - sealWeaknessBps;
    const physicalAttackAfterModifiers = Math.max(
      0,
      this.base.physicalAttack + physicalAttackBonus - physicalAttackPenalty + (transformationModifiers.physicalAttack ?? 0),
    );
    const temporaryPhysicalAttackBonusBps = beastFormPhysicalAttackBonusBps + dragonEmergencePhysicalAttackBonusBps;
    const accuracyPenaltyBps = statuses.reduce((total, status) => status.statusId === "accuracyDown" ? total + status.amountBps : total, 0);
    const dodgeBonusBps = statuses.reduce(
      (total, status) => status.statusId === "dodgeBoost" ? total + status.amountBps : total, 0,
    );

    const effective: BaseStats = {
      ...this.base,
      ...(disableFlight ? {
        physicalHitRateBps: Math.max(0, (this.base.physicalHitRateBps ?? 10_000) - 1_000),
        physicalDodgeRateBps: Math.max(0, (this.base.physicalDodgeRateBps ?? 0) - 500),
      } : {}),
      ...(accuracyPenaltyBps > 0 ? {
        physicalHitRateBps: Math.max(0, (this.base.physicalHitRateBps ?? 10_000) - accuracyPenaltyBps - (disableFlight ? 1_000 : 0)),
      } : {}),
      ...(statuses.some(status => status.statusId === "dodgeBoost" && status.hitRateBonusBps) ? {
        physicalHitRateBps: Math.max(0, (this.base.physicalHitRateBps ?? 10_000) - accuracyPenaltyBps - (disableFlight ? 1_000 : 0))
          + statuses.reduce((total, status) => status.statusId === "dodgeBoost" ? total + (status.hitRateBonusBps ?? 0) : total, 0),
      } : {}),
      maxHp: Math.max(0, this.base.maxHp + (transformationModifiers.maxHp ?? 0)),
      maxMp: Math.max(0, this.base.maxMp + (transformationModifiers.maxMp ?? 0)),
      ...(dodgeBonusBps === 0 ? {} : {
        physicalDodgeRateBps: Math.max(0, (this.base.physicalDodgeRateBps ?? 0) - (disableFlight ? 500 : 0)) + dodgeBonusBps,
        magicDodgeRateBps: (this.base.magicDodgeRateBps ?? 0) + statuses.reduce((total, status) =>
          status.statusId === "dodgeBoost" && !status.physicalOnly ? total + status.amountBps : total, 0),
      }),
      physicalAttack: physicalAttackAfterModifiers
        + Math.floor(physicalAttackAfterModifiers * temporaryPhysicalAttackBonusBps / 10_000),
      magicAttack: Math.max(0, Math.floor(
        (this.base.magicAttack + magicAttackBonus - magicAttackPenalty)
        * (10_000 + clearMirrorBonusBps + spiritGatheringBonusBps) / 10_000,
      ) + (transformationModifiers.magicAttack ?? 0)),
      physicalDefense: physicalDefenseAfterModifiers
        + Math.floor(physicalDefenseAfterModifiers * silkwormCocoonPhysicalDefenseBonusBps / 10_000),
      magicDefense: magicDefenseAfterModifiers
        + Math.floor(magicDefenseAfterModifiers * spiritGatheringBonusBps / 10_000)
        + Math.floor(magicDefenseAfterModifiers * celestialBarrierMagicDefenseBonusBps / 10_000),
      ...(this.base.sealResistanceBps === undefined && totalSealResistanceBonusBps === 0
        ? {}
        : { sealResistanceBps: (this.base.sealResistanceBps ?? 0) + totalSealResistanceBonusBps }),
      speed: Math.max(0, rolledSpeed + speedBonus - speedPenalty + (transformationModifiers.speed ?? 0)),
      ...(this.base.physicalCriticalChanceBps === undefined
        && transformationModifiers.physicalCriticalChanceBps === undefined
        && swordIntentCriticalChanceBps === 0 ? {} : {
        physicalCriticalChanceBps: (this.base.physicalCriticalChanceBps ?? 0)
          + (transformationModifiers.physicalCriticalChanceBps ?? 0)
          + swordIntentCriticalChanceBps,
      }),
      ...(this.base.physicalCriticalMultiplierBps === undefined && swordIntentCriticalDamageBps === 0 ? {} : {
        physicalCriticalMultiplierBps: (this.base.physicalCriticalMultiplierBps ?? DEFAULT_CRITICAL_MULTIPLIER_BPS)
          + swordIntentCriticalDamageBps,
      }),
      ...(this.base.magicCriticalChanceBps === undefined && transformationModifiers.magicCriticalChanceBps === undefined ? {} : {
        magicCriticalChanceBps: (this.base.magicCriticalChanceBps ?? 0) + (transformationModifiers.magicCriticalChanceBps ?? 0),
      }),
      ...(healingReceivedBps === 0 ? {} : { healingReceivedBps }),
    };
    for (const status of statuses) {
      switch (status.statusId) {
        case "calmMind": effective.magicDefense += Math.floor(this.base.magicDefense * 0.15); break;
        case "focusSpirit":
          effective.magicAttack += Math.floor(this.base.magicAttack * 0.15);
          effective.magicDefense += Math.floor(this.base.magicDefense * 0.15);
          break;
        // WEGO setting: the native text of starGale only says "spirit power increased"; 10% is used.
        case "starGale": effective.magicAttack += Math.floor(this.base.magicAttack * 0.1); break;
        case "spiritClaw": effective.magicAttack += Math.floor(this.base.magicAttack * 0.05); break;
        case "tideVortex": effective.speed = Math.floor(effective.speed * 0.8); break;
        case "spellCharge": if (status.remainingRounds === 2 && !status.sourceSkillId?.endsWith("_spell_buildup")) effective.physicalDodgeRateBps = (effective.physicalDodgeRateBps ?? 0) + 1000; break;
        case "dragonAscend": effective.physicalDodgeRateBps = Math.max(0,(effective.physicalDodgeRateBps ?? 0) - 1000); break;
        case "petHammer":
        case "lotusLamp": {
          const hammer = status.statusId === "petHammer";
          if (!hammer && statuses.some(s => s.statusId === "relicLamp")) break;
          const row = treasureById.get(hammer ? 1406 : 2302)!.levels[(status.treasureRank ?? 1) - 1];
          const scale = 10000 + (hammer ? -row[0] : row[1]);
          effective.physicalDefense = Math.floor(effective.physicalDefense * scale / 10000);
          effective.magicDefense = Math.floor(effective.magicDefense * scale / 10000);
          break;
        }
        case "fatigued":
          if (status.sourceSkillId?.endsWith("_1116")) {
            effective.physicalDefense = Math.floor(effective.physicalDefense * 0.85);
            effective.magicDefense = Math.floor(effective.magicDefense * 0.85);
          }
          break;
      }
      if (status.statusId !== "warSoulTrueBody") continue;
      if (status.attribute === "strength") effective.physicalCriticalChanceBps = (effective.physicalCriticalChanceBps ?? 0) + status.amountBps;
      if (status.attribute === "intellect") effective.magicCriticalChanceBps = (effective.magicCriticalChanceBps ?? 0) + status.amountBps;
      if (status.attribute === "guard") {
        effective.physicalCriticalResistanceBps = (effective.physicalCriticalResistanceBps ?? 0) + status.amountBps;
        effective.magicCriticalResistanceBps = (effective.magicCriticalResistanceBps ?? 0) + status.amountBps;
      }
      if (status.attribute !== "agility") continue;
      effective.sealHitBps = (effective.sealHitBps ?? 0) + status.amountBps;
      effective.physicalHitRateBps = (effective.physicalHitRateBps ?? 10_000) + status.amountBps;
      effective.magicHitRateBps = (effective.magicHitRateBps ?? 10_000) + status.amountBps;
      effective.physicalDodgeRateBps = (effective.physicalDodgeRateBps ?? 0) + status.amountBps;
      effective.magicDodgeRateBps = (effective.magicDodgeRateBps ?? 0) + status.amountBps;
    }
    return withFormationSkillStats(effective, statuses);
  }
}

/** Apply live formation stat modifiers, including thunder seal resistance. */
function withFormationSkillStats(stats: BaseStats, statuses: readonly StatusInstance[]): BaseStats {
  let next = stats;
  for (const status of statuses) {
    if (status.statusId !== "formationSkill" || status.statModifiers === undefined) continue;
    for (const [key, value] of Object.entries(status.statModifiers) as Array<[keyof BaseStats, number | undefined]>) {
      if (value === undefined) continue;
      const base = key === "physicalHitRateBps" || key === "magicHitRateBps" ? 10_000 : 0;
      next = { ...next, [key]: ((next[key] as number | undefined) ?? base) + value };
    }
  }
  return next;
}

/** Pofa, Podun, Zhanling and Lipo lower stats by a ratio of the panel value; each is independent and does not replace the generic attack or defense down. */
function soulStatusAmount(statuses: readonly StatusInstance[], statusId: SoulStatusId, baseValue: number): number {
  return statuses.reduce((total, status) => (
    status.statusId === statusId ? total + Math.floor(baseValue * status.amountBps / 10_000) : total
  ), 0);
}

/** Stealth-like statuses recognized by Stealth Raid (qianxi): stealth and concealment. */
function isStealthLikeStatus(status: StatusInstance): boolean {
  return status.statusId === "stealthed" || status.statusId === "concealmentStealth";
}

function attackModifier(
  statuses: readonly StatusInstance[],
  scope: "physical" | "magic",
  statusId: "attackUp" | "attackDown",
  baseValue: number,
): number {
  return statuses.reduce((total, status) => {
    if (status.statusId !== statusId) {
      return total;
    }
    if (status.attackScope !== "both" && status.attackScope !== scope) {
      return total;
    }
    // Percentage attack up and down both convert from base attack of the same side (physical or magic).
    const percentageAmount = Math.floor(baseValue * (("amountBps" in status ? status.amountBps : undefined) ?? 0) / 10_000);
    return total + status.amount + percentageAmount;
  }, 0);
}

function defenseModifier(
  statuses: readonly StatusInstance[],
  scope: "physical" | "magic",
  statusId: "defenseUp" | "defenseDown" | "thunderShock" | "chaosMark",
  baseValue: number,
): number {
  return statuses.reduce((total, status) => {
    if (status.statusId !== statusId) {
      return total;
    }
    if (status.defenseScope !== "both" && status.defenseScope !== scope) {
      return total;
    }
    // Percentage defense up and down both convert from base defense of the same side (physical or magic).
    const percentageAmount = Math.floor(baseValue * (("amountBps" in status ? status.amountBps : undefined) ?? 0) / 10_000);
    return total + status.amount + percentageAmount;
  }, 0);
}

export interface DamageResolution {
  hpBefore: number;
  hpAfter: number;
  transition?: DefeatTransition;
  /** Filled only by the resolver's damage request; plain direct damage may omit it. */
  critical?: boolean;
}

export interface HealResolution {
  hpBefore: number;
  hpAfter: number;
}

export abstract class BattleUnit {
  readonly superBooks: NonNullable<UnitStateBase["superBooks"]>;
  sharedSuperBook?: (skill: string) => boolean;
  focused = false;
  eternitySnapshot?: { hp: number; mp: number };
  miraclePending = false;

  restoreEternity(): void {
    if (!this.eternitySnapshot || !this.isActive()) return;
    this.resources.restoreHp(Math.min(this.eternitySnapshot.hp, this.baseStats.maxHp - this.injury));
    this.spendMp(this.mp);
    this.restoreMp(this.eternitySnapshot.mp);
    this.eternitySnapshot = undefined;
  }

  readonly spirit: UnitStateBase["spirit"];
  readonly runeDestinyId: string | undefined;
  runeBattle: NonNullable<UnitStateBase["runeBattle"]>;
  soulBattle: NonNullable<UnitStateBase["soulBattle"]>;
  starTalentBattle: NonNullable<UnitStateBase["starTalentBattle"]>;
  unyieldingTriggers: number;
  nascentGuardNetUsed: boolean;
  private currentRushingDamageBonusBps: number;
  /** Healing hexagram (gua): extra ratio added when gaining rage; applies to the first three gains each round. */
  protected guaRageBonusBps = 0;
  private guaRageGainsThisRound = 0;
  entryTime: BattleTime | undefined;
  entryRound: number;
  playerControlled: boolean;
  private readonly attributes: AttributeSheet;
  private readonly resources: ResourcePool;
  /** Each energy-using skill has its own energy, independent of the others; caps are in `energyCaps`. Set energy is separate. */
  private readonly skillEnergy: Map<AbilityId, number>;
  private readonly energyCaps: Map<AbilityId, number>;
  private currentSetEnergy: number;
  private currentStarBurst: number;
  private currentStarBurstRound: number | undefined;
  private setRageFirstUseConsumed: boolean;
  private readonly statusBook: StatusBook;
  statusReplacementRandom: (incoming: StatusInstance) => number = incoming => deterministicRoll({
    round: 0, actionId: incoming.statusId, sourceId: incoming.sourceId, targetId: this.id, checkId: "status-replacement",
  }) / BASIS_POINTS;
  onStatusReplaced?: (incoming: StatusInstance, removed: StatusInstance[]) => void;
  private readonly skills: UnitSkill[];
  private combatItemSlots: Array<InventorySlot | null> | undefined;
  private currentConsumablesUsed: number;
  private combatItemActivated: number[];
  private currentCondition: UnitState["condition"];
  // Cloud Somersault is settled within this round and never changes a hero to exited.
  withdrewWithParty = false;
  private revivable: boolean;
  private readonly cultivationLevels: CultivationLevels;
  private readonly hasCultivation: boolean;
  private readonly towerMechanics: ReadonlySet<TowerMechanicId>;
  /** Remaining built-in cooldown rounds of each rage skill on rage-locked system monsters; decremented with statuses at round end. */
  private readonly rageSkillCooldowns: Map<string, number>;
  private currentModelId: string | undefined;
  private currentSide: UnitState["side"];
  private currentUntargetable: boolean;

  protected constructor(
    protected readonly snapshot: UnitStateBase,
    public readonly kind: UnitKind,
    private readonly defeatPolicy: DefeatPolicy,
    condition: UnitState["condition"],
    private readonly mode: BattleState["mode"],
    revivable = snapshot.revivable ?? true,
  ) {
    this.entryTime = snapshot.entryTime ? { ...snapshot.entryTime } : undefined;
    this.entryRound = snapshot.entryRound ?? 1;
    this.spirit = kind === "hero" && !snapshot.cloneSourceId && snapshot.spirit ? structuredClone(snapshot.spirit) : undefined;
    this.runeDestinyId = snapshot.runeDestinyId;
    this.runeBattle = { damageRound: 0, damageTaken: 0, burstRound: 0, revivedRound: 0, sealBonus: false, ...snapshot.runeBattle };
    this.soulBattle = { ...snapshot.soulBattle };
    if (snapshot.skillIds?.includes("soul-stealth-raid") && snapshot.statuses.some(isStealthLikeStatus)) {
      this.soulBattle.stealthSeen = true;
    }
    this.starTalentBattle = structuredClone(snapshot.starTalentBattle ?? {});
    this.playerControlled = snapshot.playerControlled === true;
    this.attributes = new AttributeSheet(snapshot.baseStats);
    this.superBooks = { ...snapshot.superBooks };
    this.resources = new ResourcePool(
      snapshot.baseStats.maxHp,
      snapshot.baseStats.maxMp,
      snapshot.hp,
      snapshot.mp,
      snapshot.rage,
      snapshot.injury ?? 0,
      rageModeFor(mode, snapshot.side, kind),
      snapshot.mpLocked === true,
    );
    this.energyCaps = new Map(Object.entries(skillEnergyLimits("abilityIds" in snapshot ? snapshot.abilityIds as readonly AbilityId[] | undefined : undefined,
      "starTalentIds" in snapshot ? snapshot.starTalentIds as readonly number[] | undefined : undefined,
      this.spirit?.trueBody !== undefined)));
    this.skillEnergy = new Map([...this.energyCaps].map(([abilityId, cap]) => [
      abilityId, clamp(snapshot.skillEnergy?.[abilityId] ?? this.entrySkillEnergy(abilityId, cap), 0, cap),
    ]));
    this.currentSetEnergy = Math.min(getSetEnergyCap(snapshot.setLoadout) ?? 0,
      Math.max(0, snapshot.setEnergy ?? getSetEntryEnergy(snapshot.setLoadout, entryEnergyMode(mode, snapshot.side)) ?? 0));
    this.setRageFirstUseConsumed = snapshot.setRageFirstUseConsumed === true;
    this.currentStarBurst = kind === "hero" ? Math.min(STAR_BURST_MAX, Math.max(0, snapshot.starBurst ?? 0)) : 0;
    this.currentStarBurstRound = snapshot.starBurstRound;
    this.statusBook = new StatusBook(snapshot.statuses);
    this.unyieldingTriggers = snapshot.unyieldingTriggers ?? 0;
    this.nascentGuardNetUsed = snapshot.nascentGuardNetUsed ?? false;
    this.currentRushingDamageBonusBps = Math.min(this.rushingDamageCapBps, Math.max(0, snapshot.rushingDamageBonusBps ?? 0));
    this.skills = [...(snapshot.skills ?? [])];
    this.combatItemSlots = snapshot.combatItemSlots?.map((slot) => slot ? { ...slot } : null);
    this.currentConsumablesUsed = snapshot.consumablesUsed ?? 0;
    this.combatItemActivated = [...(snapshot.combatItemActivated ?? [])];
    this.currentCondition = condition;
    this.currentSide = snapshot.side;
    this.revivable = this.isPartyHero() || revivable;
    this.cultivationLevels = normalizeCultivationLevels(snapshot.cultivation);
    this.hasCultivation = snapshot.cultivation !== undefined;
    this.towerMechanics = new Set(snapshot.towerMechanics ?? []);
    this.rageSkillCooldowns = new Map(Object.entries(snapshot.rageSkillCooldowns ?? {}).filter(([, rounds]) => rounds > 0));
    this.currentModelId = snapshot.modelId;
    this.currentUntargetable = snapshot.untargetable === true;
  }

  get id(): UnitId {
    return this.snapshot.id;
  }

  get label(): string {
    return this.snapshot.label;
  }

  get side(): UnitState["side"] {
    return this.currentSide;
  }

  /** Any unit moved to our side can be revived: our units can be revived after falling, while enemy monsters leave as soon as they are defeated. */
  changeSide(side: UnitState["side"]): void {
    // A rage-locked unit that changes side gets its rage mode re-evaluated for the new side; the carried lock cap is not real rage.
    this.resources.clearLockedRage();
    this.currentSide = side;
    if (side === "ours") this.revivable = true;
  }

  setUntargetable(value: boolean): void {
    this.currentUntargetable = value;
  }

  get isDungeonGhost(): boolean {
    return this.snapshot.dungeonGhost === true;
  }

  get teamModifiers(): TeamModifiers | undefined {
    return this.snapshot.teamModifiers;
  }

  private isPartyHero(): boolean {
    return this.kind === "hero" && (this.mode === "pvp" || this.side === "ours") && !this.snapshot.cloneSourceId;
  }

  isPlayerCharacter(): boolean {
    return this.kind === "hero" && this.playerControlled;
  }

  get condition(): UnitState["condition"] {
    return this.currentCondition;
  }

  get baseStats(): BaseStats {
    return this.attributes.snapshot;
  }

  get hp(): number {
    return this.resources.hp;
  }

  get injury(): number {
    return this.resources.injury;
  }

  get mp(): number {
    return this.resources.mp;
  }

  get rage(): number {
    return this.resources.rage;
  }

  get level(): number {
    return Math.max(0, this.snapshot.level ?? 0);
  }

  get skillLevel(): number | undefined {
    return this.snapshot.skillLevel;
  }

  get sectSkillLevels(): number[] | undefined {
    return this.snapshot.sectSkillLevels;
  }

  /** Star talent nodes, fixed after entry; read-only checks read them directly to avoid copying the whole unit state. */
  get starTalentIds(): readonly number[] | undefined {
    return this.snapshot.starTalentIds;
  }

  get starTalentPageId(): number | undefined {
    return this.snapshot.starTalentPageId;
  }

  get sectId(): string | undefined {
    return this.snapshot.sectId;
  }

  get rushingDamageCapBps(): number {
    return starTalentPhysicalRulesFor(this.snapshot.starTalentIds ?? [], this.snapshot.starTalentPageId)
      .some(rule => rule.nativeSkillId === 8523) ? 4_000 : 3_000;
  }

  get rushingDamageBonusBps(): number {
    return this.currentRushingDamageBonusBps;
  }

  get rushingStacks(): number {
    return Math.ceil(this.rushingDamageBonusBps / 600);
  }

  addRushingDefeats(count: number): void {
    this.currentRushingDamageBonusBps = Math.min(this.rushingDamageCapBps, this.rushingDamageBonusBps + count * 600);
  }

  /** Cultivation levels (control power for summons); a read-only copy of the pre-battle snapshot that does not change during battle. */
  get cultivation(): CultivationLevels {
    return this.cultivationLevels;
  }

  /** Current energy of this skill; 0 for skills without energy. */
  energyOf(abilityId: AbilityId): number {
    return this.skillEnergy.get(abilityId) ?? 0;
  }

  /** Energy cap of this skill: its energy cost times available uses. */
  energyCapOf(abilityId: AbilityId): number {
    return this.energyCaps.get(abilityId) ?? 0;
  }

  /** Skills with energy, in the unit's skill order. */
  get energySkillIds(): AbilityId[] {
    return [...this.energyCaps.keys()];
  }

  private entrySkillEnergy(abilityId: AbilityId, cap: number): number {
    // Player-controlled sides enter with PVP_ENTRY_ENERGY in every battle; only PvE monsters enter with one full cast.
    // 战魂真身 starts from 0 in PvP (project rule, user decision 2027-01-01).
    if (abilityId === WAR_SOUL_TRUE_BODY_ABILITY && this.mode === "pvp") return 0;
    return Math.min(cap, entryEnergyMode(this.mode, this.side) === "pvp" ? PVP_ENTRY_ENERGY : getAbility(abilityId)?.energyCost ?? cap);
  }

  initializeSkillEnergy(): void {
    for (const [abilityId, cap] of this.energyCaps) {
      this.skillEnergy.set(abilityId, this.entrySkillEnergy(abilityId, cap));
    }
  }

  setModelId(modelId: string): void {
    this.currentModelId = modelId;
  }

  get combatItemSlotsSnapshot(): Array<InventorySlot | null> | undefined {
    return this.combatItemSlots?.map((slot) => slot ? { ...slot } : null);
  }

  get consumablesUsed(): number {
    return this.currentConsumablesUsed;
  }

  get combatItemActivatedSlots(): number[] {
    return [...this.combatItemActivated];
  }

  get towerMechanicIds(): TowerMechanicId[] {
    return [...this.towerMechanics];
  }

  hasTowerMechanic(mechanicId: TowerMechanicId): boolean {
    return this.towerMechanics.has(mechanicId);
  }

  /** Guixu affixes: written at battle start and fixed for the whole battle. */
  hasGuixuAffix(affixId: GuixuAffixId): boolean {
    return this.snapshot.guixuAffixes?.includes(affixId) ?? false;
  }

  /** Number of stages already cleared in the Guixu run before this unit entered. */
  get guixuClearedStages(): number {
    return this.snapshot.guixuClearedStages ?? 0;
  }

  get statuses(): StatusInstance[] {
    return this.statusBook.all;
  }

  hasSkill(skill: UnitSkill): boolean {
    return this.skills.includes(skill);
  }

  /** Book passives can also be assigned to sect-using tower monsters. */
  hasSummonSkill(skillId: string): boolean {
    if ((skillId === "mhxy-super-perception" || skillId === "mhxy-super-wisdom-root") && this.sharedSuperBook?.(skillId)) return true;
    if (this.kind === "hero" && this.snapshot.transformationBaseStats && this.hasStatus("transformationRevealed")) return false;
    const transformation = this.statuses.find(status => status.statusId === "transformation");
    if (transformation?.statusId === "transformation" && !this.hasStatus("transformationRevealed")) {
      if (transformation.skillId === skillId) return true;
      if (this.kind === "hero" && this.snapshot.transformationBaseStats) return false;
    }
    return this.snapshot.skillIds?.includes(skillId) ?? false;
  }

  hasStatus(statusId: StatusInstance["statusId"]): boolean {
    return this.statusBook.has(statusId);
  }

  hasEnergyBlockFor(abilityId: AbilityId): boolean {
    return this.statuses.some((status) => (
      status.statusId === "energyBlocked" && status.abilityId === abilityId
    ));
  }

  resetRoundTriggers(): void {
    this.statusBook.resetRoundTriggers();
  }

  consumeFirstHitFear(): boolean {
    return this.statusBook.consumeFirstHitFear();
  }

  markFearOnHit(): void {
    this.statusBook.markFearOnHit();
  }

  consumeHealingReversal(): boolean {
    return this.statusBook.consumeHealingReversal();
  }

  consumeSwordGuardian(): boolean {
    return this.statusBook.consumeSwordGuardian();
  }

  consumeSwordSpirit(round: number): boolean {
    return this.statusBook.consumeSwordSpirit(round);
  }

  hasTrait(_trait: SummonTrait): boolean {
    return false;
  }

  get combatItemOwnerId(): UnitId | undefined { return this.snapshot.combatItemOwnerId; }

  get summonAidExpiresRound(): number | undefined { return this.snapshot.summonAidExpiresRound; }

  get summonOwnerId(): UnitId | undefined {
    return this.snapshot.summonOwnerId;
  }

  isActive(): boolean {
    return this.condition === "active" && !this.withdrewWithParty;
  }

  isTargetable(): boolean {
    return this.isActive()
      && !this.currentUntargetable
      && !this.hasStatus("setImmortalityPhase");
  }

  isExited(): boolean {
    return this.condition === "exited";
  }

  effectiveStats(): BaseStats {
    const revealed = this.hasStatus("transformationRevealed");
    const transformation = this.statuses.find(status => status.statusId === "transformation");
    if (this.snapshot.transformationBaseStats && revealed || transformation?.statusId === "transformation") {
      const base = this.snapshot.transformationBaseStats ?? this.snapshot.baseStats;
      const transformed = !revealed && transformation?.statusId === "transformation" && transformation.skillId
        ? applyTransformationSkillStats(base, [transformation.skillId], this.level) : base;
      return new AttributeSheet(transformed).effective(this.statusBook.all, this.snapshot.speedRollBps ?? 0, this.isFlightDisabled());
    }
    return this.attributes.effective(this.statusBook.all, this.snapshot.speedRollBps ?? 0, this.isFlightDisabled());
  }

  isFlightDisabled(): boolean {
    return this.hasSummonSkill("flight") && !this.hasSummonSkill("advanced-flight")
      && this.statuses.some(status => status.statusId === "lightSleep" || status.disablesFlight === true);
  }

  /** Temporary skill permission used only by star talents; plain units do not have it. */
  hasDouturnAbility(_abilityId: AbilityId, _round: number): boolean {
    return false;
  }

  actionSkipReason(ability: AbilityDefinition, round = 0): ActionSkipReason | undefined {
    switch (this.condition) {
      case "downed":
        return "downed";
      case "ghost":
        return "ghost";
      case "exited":
        return "exited";
      case "active":
        break;
    }

    const state = this.toState();
    if (!meetsAbilitySkillLevel(ability, this)) return "unavailable-ability";
    if ((this.rageSkillCooldowns.get(ability.id) ?? 0) > 0) return "rage-skill-cooldown";
    const nightShadowSkill = TIANMO_NIGHT_SHADOW_SKILLS.has(ability.id);
    // While a player summon is stealthed by a stealth skill it can only basic attack, defend, use items and similar, not skills; monster stealth outside player battles has no such limit.
    // A player summon is on our side or carries a collection id (the opposing summon in a player battle); a hero's own stealth follows sect rules.
    const playerSummon = state.kind === "summon" && (state.side === "ours" || state.collectionSummonId !== undefined);
    if (playerSummon && this.hasStatus("stealthed")
      && !["basicAttack", "defend", "useItem", "protect", "flee"].includes(ability.id)
      && !nightShadowSkill
      && (this.hasSummonSkill("mhxy-super-invisibility") || this.hasSummonSkill("invisibility") || this.hasSummonSkill("advanced-invisibility"))) {
      return "stealthed";
    }
    if (
      ability.sectId !== undefined
      && (state.kind === "system" || !state.abilityIds?.includes(ability.id)
        || state.kind === "summon" && state.sectId !== ability.sectId)
      && !this.hasDouturnAbility(ability.id, round)
    ) {
      return "unavailable-ability";
    }
    if (this.statuses.some(status => status.statusId === "dizzy" && (status.activeFromRound ?? 0) <= round)) {
      return "dizzy";
    }
    // formationFrozen (Hanfeng Xiying freeze): cannot take any action.
    if (this.statusBook.has("formationFrozen")) return "sealed";
    if (this.statuses.some(status => status.statusId === "resting"
      && (status.activeFromRound ?? 0) <= round) && ability.id !== "useItem") {
      return "resting";
    }

    if (
      this.statusBook.has("fatigued")
      && ability.id !== "callSummon"
      && ability.id !== "callNascentSpirit"
      && !(["defend", "protect"].includes(ability.id) && this.statuses.some(status => status.statusId === "fatigued" && status.allowDefensiveCommands === true))
      && !(ability.id === "useItem" && !this.statuses.some(status => status.statusId === "fatigued" && status.allowItems === false))
    ) {
      return "fatigued";
    }

    if (
      this.statusBook.has("skillLocked")
      && blockedBySeal(ability, "skills")
    ) {
      return "skill-locked";
    }

    if (
      this.statusBook.has("exorcismTower")
      && !["defend", "basicAttack", "useItem"].includes(ability.id)
    ) {
      return "exorcism-tower";
    }

    if (
      ability.requiresStatus !== undefined
      && !this.statusBook.has(ability.requiresStatus)
      && !(nightShadowSkill && this.hasStatus("nightShadow"))
      && !ability.prepareIfMissingStatus
      && ability.missingStatusFallbackAbilityId === undefined
    ) {
      return "unavailable-ability";
    }

    if (
      ability.characterId !== undefined
      && (state.kind !== "hero" || state.characterId !== ability.characterId)
    ) {
      return "unavailable-ability";
    }

    // lightSleep: cannot do anything; wakes only when hit by HP damage.
    if (this.statusBook.has("lightSleep")) {
      return "asleep";
    }
    return sealedForAction(this.statusBook.all, ability, round) ? "sealed" : undefined;
  }

  spendMp(amount: number): ResourceChange {
    return this.resources.spendMp(amount);
  }

  /** Only for scenarios that explicitly swap battle slices; caps still come from the unit's own panel. */
  setResource(field: "hp" | "mp", value: number): ResourceChange {
    return this.resources.setValue(field, value);
  }

  /** Inactive units (down, ghost, removed) get no MP by default; callers that must restore MP to them pass `allowInactive` explicitly. */
  restoreMp(amount: number, options: ResourceRestoreOptions = {}): ResourceChange {
    if (!this.isActive() && !options.allowInactive) return { before: this.mp, after: this.mp };
    if (this.hasStatus("manaCorrosion")) return { before: this.mp, after: this.mp };
    return this.resources.restoreMp(amount);
  }

  /** Units whose rage mode is not normal never gain or lose rage, so callers can skip rage gain calculations. */
  get rageMode(): RageMode {
    return this.resources.rageMode;
  }

  /** Inactive units gain no rage by default, same rule as `restoreMp`. */
  restoreRage(amount: number, options: ResourceRestoreOptions = {}): ResourceChange {
    if (this.rageMode !== "normal") return { before: this.rage, after: this.rage };
    if (!this.isActive() && !options.allowInactive) return { before: this.rage, after: this.rage };
    // The rage block of energyBlocked (Guiying Chanshen) covers every rage gain path (damage, passives and direct restore),
    // and does not reuse the multiplier or round-end damage status of the Mowang mountain Fennian.
    if (this.statuses.some(status => status.statusId === "energyBlocked" && status.blocksRage === true)) {
      return { before: this.rage, after: this.rage };
    }
    let gain = Math.max(0, amount);
    if (this.guaRageBonusBps > 0 && gain > 0 && this.guaRageGainsThisRound < 3) {
      this.guaRageGainsThisRound += 1;
      gain += Math.floor(gain * this.guaRageBonusBps / 10_000) + 1;
    }
    const rageGainMultiplierBps = this.statuses.reduce(
      (multiplier, status) => status.statusId === "rageSuppressed"
        ? Math.floor(multiplier * status.rageGainMultiplierBps / 10_000)
        : multiplier,
      10_000,
    );
    return this.resources.restoreRage(
      Math.floor(gain * rageGainMultiplierBps / 10_000),
    );
  }

  spendRage(amount: number): ResourceChange {
    return this.resources.spendRage(amount);
  }

  spendEnergy(abilityId: AbilityId, amount: number): ResourceChange {
    const before = this.energyOf(abilityId);
    if (!this.skillEnergy.has(abilityId)) return { before, after: before };
    const after = clamp(before - Math.max(0, amount), 0, this.energyCapOf(abilityId));
    this.skillEnergy.set(abilityId, after);
    return { before, after };
  }

  get setLoadout(): Readonly<UnitState["setLoadout"]> { return this.snapshot.setLoadout; }

  get setEnergy(): number { return this.currentSetEnergy; }

  restoreSetEnergy(amount: number): ResourceChange {
    const before = this.currentSetEnergy;
    this.currentSetEnergy = Math.min(getSetEnergyCap(this.snapshot.setLoadout) ?? 0, before + Math.max(0, amount));
    return { before, after: this.currentSetEnergy };
  }

  get starBurst(): number { return this.currentStarBurst; }
  get starBurstRound(): number | undefined { return this.currentStarBurstRound; }

  /** Returns "sect/school" while star burst is active this round; undefined for other units and rounds. */
  activeStarBurst(_round: number): string | undefined { return undefined; }

  /** Spends star burst and records the activation round; does not activate if star burst is insufficient. */
  activateStarBurst(cost: number, round: number): ResourceChange | undefined {
    const before = this.currentStarBurst;
    if (this.kind !== "hero" || before < cost) return undefined;
    this.currentStarBurst = before - cost;
    this.currentStarBurstRound = round;
    return { before, after: this.currentStarBurst };
  }

  /** Only heroes have star burst. */
  gainStarBurst(amount: number): ResourceChange {
    const before = this.currentStarBurst;
    if (this.kind === "hero") {
      this.currentStarBurst = Math.min(STAR_BURST_MAX, before + Math.max(0, amount));
    }
    return { before, after: this.currentStarBurst };
  }

  spendSetEnergy(amount: number): ResourceChange {
    const before = this.currentSetEnergy;
    this.currentSetEnergy = Math.max(0, before - Math.max(0, amount));
    return { before, after: this.currentSetEnergy };
  }

  restoreEnergy(abilityId: AbilityId, amount: number): ResourceChange {
    const before = this.energyOf(abilityId);
    if (!this.skillEnergy.has(abilityId)) return { before, after: before };
    const after = clamp(before + Math.max(0, amount), 0, this.energyCapOf(abilityId));
    this.skillEnergy.set(abilityId, after);
    return { before, after };
  }

  getConsumable(slotIndex: number, actorKind: UnitState["kind"] = this.kind): { slot: InventorySlot; item: InventoryItemDefinition } | null {
    const slot = this.combatItemSlots?.[slotIndex];
    if (!slot) {
      return null;
    }
    const item = getInventoryItem(slot.itemId);
    const entry = actorKind === "hero" ? item.interactions.battleCharacterUse : item.interactions.battleSummonUse;
    return entry.function === "useCombatItem" && slot.quantity > 0
      && (item.combatEffect?.kind !== "hidden-weapon" || (slot.remainingUses ?? 0) > 0)
      ? { slot: { ...slot }, item } : null;
  }

  consumeConsumable(
    slotIndex: number,
  ): { item: InventoryItemDefinition; quality?: number; remainingQuantity: number } | null {
    if (!this.combatItemSlots) {
      return null;
    }
    const consumed = consumeInventorySlot(this.combatItemSlots, slotIndex);
    if (!consumed) {
      return null;
    }
    this.combatItemSlots = consumed.slots;
    this.currentConsumablesUsed += 1;
    if (!this.combatItemActivated.includes(slotIndex)) this.combatItemActivated.push(slotIndex);
    return {
      item: consumed.item,
      ...(consumed.quality === undefined ? {} : { quality: consumed.quality }),
      remainingQuantity: consumed.remainingQuantity,
    };
  }

  lethalOutcome(context: DefeatContext): DefeatTransition {
    if (context.lethalReviveHp !== undefined) return { type: "revived", hpAfter: Math.max(1, context.lethalReviveHp) };
    if (!this.canRevive() || this.kind === "summon" && this.hasStatus("reviveBlocked")) return { type: "exited" };
    return this.activeDefeatPolicy().onLethalDamage(context);
  }

  protected activeDefeatPolicy(): DefeatPolicy {
    return this.defeatPolicy;
  }

  protected canRevive(): boolean {
    return this.revivable;
  }

  applyDamage(amount: number, context: DefeatContext): DamageResolution | null {
    if (!this.isTargetable()) {
      return null;
    }

    const damage = this.resources.damage(amount);
    const transition = damage.after === 0 ? this.applyDefeat(this.lethalOutcome(context)) : undefined;

    return {
      hpBefore: damage.before,
      hpAfter: damage.after,
      transition,
    };
  }

  /** ignoreHealingBlock: healing from element absorption ignores healing block. */
  applyHeal(amount: number, ignoreHealingBlock = false): HealResolution | null {
    if (!this.isTargetable() || (!ignoreHealingBlock && this.hasStatus("lingeringMelody"))) {
      return null;
    }

    const healing = this.resources.heal(amount);
    return { hpBefore: healing.before, hpAfter: healing.after };
  }

  addInjury(amount: number): ResourceChange {
    return this.resources.addInjury(amount);
  }

  restoreInjury(amount: number): ResourceChange {
    return this.resources.restoreInjury(amount);
  }

  formationBlockReason(statusId: StatusInstance["statusId"], sourceId: UnitId) {
    if (this.hasStatus("formationColdCamp") && statusPolarity(statusId) === "buff") return "buff-blocked";
    if (this.hasStatus("formationSkill") && statusPolarity(statusId) === "debuff"
      && statusId !== "medicineDigestion" && statusId !== "wineResistance"
      && !(sourceId === this.id && ["fatigued", "resting", "weakened", "skillLocked"].includes(statusId))
      && this.statuses.some(status => status.statusId === "formationSkill" && status.skillId === 617)) return "abnormal-immune";
    return undefined;
  }

  private storeStatus(status: StatusInstance): void {
    if (statusPolarity(status.statusId) === "debuff") status.initialRounds ??= status.remainingRounds;
    if (this.formationBlockReason(status.statusId, status.sourceId)) return;
    // soul-stealth-raid: remember entering a stealth-like status; the next physical attack after it ends adds fixed damage.
    if (isStealthLikeStatus(status) && this.hasSummonSkill("soul-stealth-raid")) this.soulBattle.stealthSeen = true;
    if ("setId" in status && status.setId && !status.sourceSkillId) status.sourceSkillId = `set_${status.setId}`;
    const removed = this.statusBook.apply(status, () => this.statusReplacementRandom(status));
    if (removed.length > 0) this.onStatusReplaced?.(status, removed);
  }

  /** stealable: only normal buffs from sect support skills can be stolen by Feilong Tanyunshou. special: a special status applied by a special-source skill. */
  applyStatus(
    effect: Extract<AbilityEffect, { kind: "status" }>,
    sourceId: UnitId,
    stealable = false,
    special = false,
    sourceSkillId?: string,
  ): StatusInstance {
    const status = this.buildStatus(effect, sourceId, stealable, special, sourceSkillId);
    this.storeStatus(status);
    return status;
  }

  /** Builds the status to apply from this unit's current panel without writing it; the apply entry uses it to compare special status strength. */
  buildStatus(
    effect: Extract<AbilityEffect, { kind: "status" }>,
    sourceId: UnitId,
    stealable = false,
    special = false,
    sourceSkillId?: string,
  ): StatusInstance {
    // Percentage speed/defense reductions are snapshotted when the status is applied.
    // The status model stores fixed points, so later stat changes do not silently
    // change an already-applied debuff.
    const percentage = effect.amountBps === undefined
      ? undefined
      : Math.min(10_000, Math.max(0, effect.amountBps));
    // Percentage attack up and defense up keep basis points and convert from the physical or magic base panel at resolution.
    const normalizedEffect = percentage === undefined
      ? effect
      : effect.statusId === "speedUp"
          ? { ...effect, amount: Math.floor(this.baseStats.speed * percentage / 10_000) }
        : effect.statusId === "speedDown"
        ? {
            ...effect,
            amount: Math.floor(this.effectiveStats().speed * percentage / 10_000),
          }
        : effect;
    const created = createStatus(normalizedEffect, sourceId);
    const status: StatusInstance = {
      ...created,
      ...(sourceSkillId === undefined ? {} : { sourceSkillId }),
      ...(stealable ? { stealable: true } : {}),
      ...(special ? { special: true } : {}),
    };
    return status;
  }

  applySetDamageBoost(setId: string, effect: SetEffect, sourceId: UnitId): StatusInstance | null {
    if (effect.damageKind === undefined) {
      return null;
    }

    const status: StatusInstance = {
      statusId: "setDamageBoost",
      sourceId,
      remainingRounds: 1,
      setId,
      damageKind: effect.damageKind,
      damageBonusBps: Math.max(0, effect.damageBonusBps ?? 0),
      criticalChanceBonusBps: Math.max(0, effect.criticalChanceBonusBps ?? 0),
    };
    this.storeStatus(status);
    return status;
  }

  /** Writes an already-built status instance directly; set rules use it to apply compound statuses. */
  applyStatusInstance(status: StatusInstance): void {
    this.storeStatus(status);
  }

  applySetEffect(setId: string, effect: SetEffect, sourceId: UnitId): StatusInstance[] {
    const statuses: StatusInstance[] = [];
    if (effect.damageKind !== undefined) {
      const damageStatus = this.applySetDamageBoost(setId, effect, sourceId);
      if (damageStatus) {
        statuses.push(damageStatus);
      }
    }
    if (effect.healingLevelMultiplier !== undefined) {
      statuses.push({
        statusId: "setRecoveryBoost",
        sourceId,
        remainingRounds: 1,
        setId,
        levelMultiplier: Math.max(0, effect.healingLevelMultiplier),
        minimumMultiplierBps: Math.max(0, effect.healingMinimumBps ?? 10_000),
        maximumMultiplierBps: Math.max(0, effect.healingMaximumBps ?? 13_000),
      });
    }
    if (
      effect.defenseBonusBps !== undefined
      || effect.incomingDamageReductionBps !== undefined
      || effect.outgoingDamageReductionBps !== undefined
    ) {
      statuses.push({
        statusId: "setResilience",
        sourceId,
        remainingRounds: 1,
        setId,
        defenseBonusBps: Math.max(0, effect.defenseBonusBps ?? 0),
        incomingDamageReductionBps: Math.max(0, effect.incomingDamageReductionBps ?? 0),
        outgoingDamageReductionBps: Math.max(0, effect.outgoingDamageReductionBps ?? 0),
      });
    }
    if (effect.wardReductionBps !== undefined && effect.wardDamageKind !== undefined) {
      statuses.push({
        statusId: "setResilience",
        sourceId,
        remainingRounds: 1,
        setId,
        defenseBonusBps: 0,
        incomingDamageReductionBps: Math.max(0, effect.wardReductionBps),
        outgoingDamageReductionBps: 0,
        damageKind: effect.wardDamageKind,
      });
    }
    if (effect.magicStatBonusBps !== undefined) {
      statuses.push({
        statusId: "setSpiritGathering",
        sourceId,
        remainingRounds: Math.max(1, effect.magicStatBonusRounds ?? 3),
        setId,
        magicStatBonusBps: Math.max(0, effect.magicStatBonusBps),
      });
    }
    if (effect.celestialBarrier !== undefined) {
      statuses.push({
        statusId: "setCelestialBarrier",
        sourceId,
        remainingRounds: Math.max(1, effect.celestialBarrier.remainingRounds),
        setId,
        magicDefenseBonusBps: Math.max(0, effect.celestialBarrier.magicDefenseBonusBps),
        sealResistanceBps: Math.max(0, effect.celestialBarrier.sealResistanceBps),
      });
    }
    if (effect.silkwormCocoon !== undefined) {
      statuses.push({
        statusId: "setSilkwormCocoon",
        sourceId,
        remainingRounds: Math.max(1, effect.silkwormCocoon.remainingRounds),
        setId,
        physicalDefenseBonusBps: Math.max(0, effect.silkwormCocoon.physicalDefenseBonusBps),
        sealResistanceBps: Math.max(0, effect.silkwormCocoon.sealResistanceBps),
      });
    }
    if (effect.dragonEmergence !== undefined) {
      statuses.push({
        statusId: "setDragonEmergence",
        sourceId,
        remainingRounds: Math.max(1, effect.dragonEmergence.remainingRounds),
        setId,
        physicalAttackBonusBps: Math.max(0, effect.dragonEmergence.physicalAttackBonusBps),
      });
    }
    if (effect.lotusSalvation !== undefined) {
      statuses.push({
        statusId: "setLotusSalvation",
        sourceId,
        remainingRounds: Math.max(1, effect.lotusSalvation.remainingRounds),
        setId,
        hpLevelMultiplier: Math.max(0, effect.lotusSalvation.hpLevelMultiplier),
        injuryLevelMultiplier: Math.max(0, effect.lotusSalvation.injuryLevelMultiplier),
      });
    }
    if (effect.manaConcentration !== undefined) {
      statuses.push({
        statusId: "setManaConcentration",
        sourceId,
        remainingRounds: Math.max(1, effect.manaConcentration.remainingRounds),
        setId,
        levelMultiplier: Math.max(0, effect.manaConcentration.levelMultiplier),
      });
    }
    if (effect.lifeContinuance !== undefined) {
      statuses.push({
        statusId: "setLifeContinuance",
        sourceId,
        remainingRounds: Math.max(1, effect.lifeContinuance.remainingRounds),
        setId,
        levelMultiplier: Math.max(0, effect.lifeContinuance.levelMultiplier),
      });
    }
    if (effect.deathEntanglement !== undefined) {
      statuses.push({
        statusId: "deathTether",
        sourceId,
        remainingRounds: Math.max(1, effect.deathEntanglement.remainingRounds),
        sealResistanceBps: Math.max(0, effect.deathEntanglement.sealResistanceBps),
      });
      statuses.push({
        statusId: "fearOnFirstHit",
        sourceId,
        remainingRounds: Math.max(1, effect.deathEntanglement.remainingRounds),
        chanceBps: Math.min(10_000, Math.max(0, effect.deathEntanglement.fearChanceBps)),
        triggeredThisRound: false,
        oncePerRound: true,
      });
    }
    if (effect.beastForm) {
      statuses.push({
        statusId: "beastForm",
        sourceId,
        sourceSkillId: `set_${setId}`,
        remainingRounds: Math.max(1, effect.beastFormRounds ?? 3),
        ...(effect.beastFormPhysicalAttackBonusBps === undefined ? {} : {
          physicalAttackBonusBps: Math.max(0, effect.beastFormPhysicalAttackBonusBps),
        }),
      });
    }
    if (effect.immortality) {
      statuses.push({ statusId: "setImmortality", sourceId, remainingRounds: 99, setId });
    }
    if (effect.rageCostReductionBps !== undefined) {
      statuses.push({
        statusId: "setRageDiscount",
        sourceId,
        remainingRounds: 99,
        setId,
        discountBps: Math.max(0, effect.rageCostReductionBps),
        baseCostReduction: Math.max(0, effect.rageBaseCostReduction ?? 0),
        used: this.setRageFirstUseConsumed,
      });
    }
    for (const status of statuses) {
      status.sourceSkillId = `set_${setId}`;
      this.storeStatus(status);
    }
    return statuses;
  }

  consumeSetImmortality(): boolean {
    return this.removeStatuses((status) => status.statusId === "setImmortality", 1).length > 0;
  }

  forceDown(): DefeatTransition | null {
    if (!this.isActive()) {
      return null;
    }
    const transition = this.applyDefeat(
      this.revivable
        ? { type: "downed" }
        : { type: "exited" },
    );
    this.resources.damage(this.hp);
    return transition;
  }

  /** Final tower exit for bells and puppets, kept separate from revivable downing. */
  forceExit(): DefeatTransition | null {
    if (!this.isActive() || this.isPartyHero()) {
      return null;
    }
    const transition = this.applyDefeat({ type: "exited" });
    this.resources.damage(this.hp);
    return transition;
  }

  /** Corpse explosion or soul suppression removes a ghost corpse from the field; callers restrict this to ghost targets. */
  consumeGhostCorpse(): DefeatTransition | null {
    if (this.isPartyHero()) return null;
    return this.condition === "ghost" || this.condition === "downed" ? this.applyDefeat({ type: "exited", corpseRemoved: true }) : null;
  }

  /** Escape exit only changes the battle position, keeps current HP, and triggers no kill or death passives. */
  forceEscapeExit(): boolean {
    if (!this.isActive() || this.isPartyHero()) {
      return false;
    }
    this.currentCondition = "exited";
    return true;
  }

  consumeRageDiscount(): Extract<StatusInstance, { statusId: "setRageDiscount" }> | null {
    const consumed = this.statusBook.consumeSetRageDiscount();
    if (consumed) this.setRageFirstUseConsumed = true;
    return consumed;
  }

  recordSpellMarkDamage(amount: number, damageKind: "physical" | "magic"): void {
    this.statusBook.recordSpellMarkDamage(amount, damageKind);
  }

  takeSpellMarkTriggers(): Array<{ sourceId: UnitId; damage: number }> {
    return this.statusBook.takeSpellMarkTriggers();
  }

  absorbShield(amount: number): { absorbed: number; remaining: number } {
    return this.statusBook.absorbShield(amount);
  }

  removeStatuses(
    predicate: (status: StatusInstance) => boolean,
    maximumStatuses?: number,
  ): StatusInstance[] {
    return this.statusBook.remove(predicate, maximumStatuses);
  }

  // Status snapshots are copies. Match the selected instance, including its origin and scope.
  removeStatusInstance(selected: StatusInstance): StatusInstance[] {
    const key = normalStatusKind(selected)?.key;
    return this.removeStatuses(status => status.statusId === selected.statusId && status.sourceId === selected.sourceId
      && status.sourceSkillId === selected.sourceSkillId && normalStatusKind(status)?.key === key, 1);
  }

  reviveFromDowned(hpAmount: number): number | null {
    if (!this.revivable || this.condition !== "downed" || this.hasStatus("reviveBlocked")) {
      return null;
    }

    this.currentCondition = "active";
    this.resources.restoreHp(Math.max(1, hpAmount));
    return this.hp;
  }

  /** Only for boss scripts that raise an enemy hero who was defeated and removed; an escape exit keeps HP and is not raised. */
  reviveExitedForScript(hpAmount: number): number | null {
    if (this.kind !== "hero" || this.side !== "enemy" || this.condition !== "exited" || this.hp !== 0) return null;
    this.currentCondition = "active";
    this.resources.restoreHp(Math.max(1, hpAmount));
    return this.hp;
  }

  /** Only for dungeon scripts that revive system enemies carrying a seat id; enemies leave as soon as they are defeated, and callers must still check the real cause of death. */
  reviveForDungeonScript(hpAmount: number): number | null {
    if (this.kind !== "system" || !this.snapshot.dungeonSeatId || this.hp !== 0
      || (this.condition !== "downed" && this.condition !== "exited")) return null;
    this.removeStatuses(status => status.statusId === "reviveBlocked");
    this.currentCondition = "active";
    this.resources.restoreHp(Math.max(1, hpAmount));
    return this.hp;
  }

  reviveFromGhost(hpAmount: number): number | null {
    if (
      !this.canRevive()
      || this.condition !== "ghost"
      || this.hasStatus("reviveBlocked")
      || this.hasStatus("reviveCooldown")
    ) {
      return null;
    }

    this.currentCondition = "active";
    this.setReviveRoundsRemaining(undefined);
    this.resources.restoreHp(Math.max(1, hpAmount));
    return this.hp;
  }

  tickStatuses(): StatusInstance[] {
    this.guaRageGainsThisRound = 0;
    for (const [abilityId, rounds] of this.rageSkillCooldowns) {
      if (rounds <= 1) this.rageSkillCooldowns.delete(abilityId);
      else this.rageSkillCooldowns.set(abilityId, rounds - 1);
    }
    return this.statusBook.tick();
  }

  startCooldown(abilityId: AbilityId, rounds: number): void {
    this.rageSkillCooldowns.set(abilityId, rounds);
  }

  /** A rage-locked system monster starts the built-in cooldown of a rage skill after using it; other units pay rage as usual with no cooldown.
   * Unseal rage skills and monsters marked `rageSkillCooldownFree` have no cooldown. */
  startRageSkillCooldown(ability: AbilityDefinition): void {
    if (ability.id === "summon_super_miracle" || ability.id === "summon_super_eternity") {
      this.rageSkillCooldowns.set(ability.id, 150);
    } else if (this.rageMode === "locked" && !this.snapshot.rageSkillCooldownFree && rageSkillHasCooldown(ability)) {
      this.rageSkillCooldowns.set(ability.id, MONSTER_RAGE_SKILL_COOLDOWN_ROUNDS);
    }
  }

  advanceLifecycle(): LifecycleTransition | null {
    const transition = this.activeDefeatPolicy().onRoundEnd({
      condition: this.currentCondition,
      reviveRoundsRemaining: this.reviveRoundsRemaining(),
    });

    if (!transition) {
      return null;
    }

    if (transition.type === "ghost-tick") {
      this.currentCondition = "ghost";
      this.setReviveRoundsRemaining(transition.reviveRoundsRemaining);
    } else {
      this.currentCondition = "active";
      this.setReviveRoundsRemaining(undefined);
      this.resources.restoreHp(transition.hpAfter);
    }

    return transition;
  }

  countsAsDefeated(): boolean {
    return this.withdrewWithParty || this.activeDefeatPolicy().countsAsDefeated(this.currentCondition);
  }

  protected reviveRoundsRemaining(): number | undefined {
    return undefined;
  }

  protected setReviveRoundsRemaining(_value: number | undefined): void {}

  protected applyDefeat(transition: DefeatTransition): DefeatTransition {
    switch (transition.type) {
      case "downed":
        this.currentCondition = "downed";
        if (clearsRageOnKnockdown(this.kind)) this.resources.spendRage(this.rage);
        if (this.mode === "pvp") this.resources.addInjury(this.baseStats.maxHp);
        break;
      case "ghost":
        this.currentCondition = "ghost";
        this.setReviveRoundsRemaining(transition.reviveRoundsRemaining);
        break;
      case "revived":
        this.currentCondition = "active";
        this.setReviveRoundsRemaining(undefined);
        this.resources.restoreHp(transition.hpAfter);
        break;
      case "exited":
        this.currentCondition = "exited";
        this.setReviveRoundsRemaining(undefined);
        break;
    }

    return transition;
  }

  protected stateBase(): UnitStateBase {
    // Assign field by field instead of spreading a temporary object: training rollouts call this many times per round; fields and order match the spread form exactly.
    const state = {} as UnitStateBase;
    if (Object.keys(this.superBooks).length) state.superBooks = { ...this.superBooks };
    if (this.spirit) {
      state.spirit = structuredClone(this.spirit);
    }
    if (this.runeDestinyId) {
      state.runeDestinyId = this.runeDestinyId;
      state.runeBattle = { ...this.runeBattle };
    }
    if (Object.keys(this.soulBattle).length !== 0) {
      state.soulBattle = { ...this.soulBattle };
    }
    state.id = this.id;
    if (this.isPlayerCharacter()) {
      state.playerControlled = true;
    }
    if (this.entryTime) {
      state.entryTime = { ...this.entryTime };
    }
    if (this.entryRound > 1) state.entryRound = this.entryRound;
    if (this.snapshot.dungeonSeatId !== undefined) {
      state.dungeonSeatId = this.snapshot.dungeonSeatId;
    }
    if (this.snapshot.teamModifiers !== undefined) {
      state.teamModifiers = { ...this.snapshot.teamModifiers };
    }
    if (this.snapshot.dungeonGhost !== undefined) {
      state.dungeonGhost = this.snapshot.dungeonGhost;
    }
    if (this.currentUntargetable) {
      state.untargetable = true;
    }
    if (this.snapshot.aiProfile !== undefined) {
      state.aiProfile = { ...this.snapshot.aiProfile };
    }
    if (this.snapshot.rageSkillCooldownFree) {
      state.rageSkillCooldownFree = true;
    }
    if (this.rageSkillCooldowns.size !== 0) {
      state.rageSkillCooldowns = Object.fromEntries(this.rageSkillCooldowns);
    }
    if (this.snapshot.mpLocked) {
      state.mpLocked = true;
    }
    if (this.snapshot.sectId !== undefined) {
      state.sectId = this.snapshot.sectId;
    }
    if (this.snapshot.pathId !== undefined) {
      state.pathId = this.snapshot.pathId;
    }
    if (this.snapshot.starTalentPageId !== undefined) {
      state.starTalentPageId = this.snapshot.starTalentPageId;
    }
    if (this.snapshot.starTalentIds !== undefined) {
      state.starTalentIds = [...this.snapshot.starTalentIds];
    }
    if (this.snapshot.starTalentResonanceEffectId !== undefined) {
      state.starTalentResonanceEffectId = this.snapshot.starTalentResonanceEffectId;
    }
    if (this.snapshot.starTalentResonanceLevel !== undefined) {
      state.starTalentResonanceLevel = this.snapshot.starTalentResonanceLevel;
    }
    if (Object.keys(this.starTalentBattle).length !== 0) {
      state.starTalentBattle = structuredClone(this.starTalentBattle);
    }
    if (this.snapshot.weaponPhysicalAttack !== undefined) {
      state.weaponPhysicalAttack = this.snapshot.weaponPhysicalAttack;
    }
    if (this.snapshot.role !== undefined) {
      state.role = this.snapshot.role;
    }
    state.label = this.label;
    if (this.snapshot.cloneSourceId !== undefined) {
      state.cloneSourceId = this.snapshot.cloneSourceId;
    }
    if (this.snapshot.isBoss !== undefined) {
      state.isBoss = this.snapshot.isBoss;
    }
    if (this.snapshot.summonOwnerId !== undefined) {
      state.summonOwnerId = this.snapshot.summonOwnerId;
    }
    if (this.snapshot.summonAidExpiresRound !== undefined) {
      state.summonAidExpiresRound = this.snapshot.summonAidExpiresRound;
    }
    state.side = this.side;
    if (this.snapshot.revivable !== undefined) {
      state.revivable = this.revivable;
    }
    state.baseStats = this.baseStats;
    if (this.snapshot.transformationBaseStats) {
      state.transformationBaseStats = { ...this.snapshot.transformationBaseStats };
    }
    if (this.snapshot.transformationBaseModelId) {
      state.transformationBaseModelId = this.snapshot.transformationBaseModelId;
    }
    if (this.snapshot.attributePoints) {
      state.attributePoints = { ...this.snapshot.attributePoints };
    }
    state.hp = this.hp;
    if (this.unyieldingTriggers !== 0) {
      state.unyieldingTriggers = this.unyieldingTriggers;
    }
    if (this.nascentGuardNetUsed) state.nascentGuardNetUsed = true;
    if (this.rushingDamageBonusBps !== 0) {
      state.rushingDamageBonusBps = this.rushingDamageBonusBps;
    }
    if (this.injury !== 0) {
      state.injury = this.injury;
    }
    state.mp = this.mp;
    state.rage = this.rage;
    if (this.setRageFirstUseConsumed) {
      state.setRageFirstUseConsumed = true;
    }
    if (this.kind === "hero") {
      state.starBurst = this.currentStarBurst;
    }
    if (this.currentStarBurstRound !== undefined) {
      state.starBurstRound = this.currentStarBurstRound;
    }
    if (this.snapshot.level !== undefined) {
      state.level = this.snapshot.level;
    }
    if (this.snapshot.skillLevel !== undefined) {
      state.skillLevel = this.snapshot.skillLevel;
    }
    if (this.snapshot.sectSkillLevels !== undefined) state.sectSkillLevels = [...this.snapshot.sectSkillLevels];
    if (this.skillEnergy.size > 0) state.skillEnergy = Object.fromEntries(this.skillEnergy);
    state.statuses = this.statuses;
    if (this.snapshot.setLoadout !== undefined) {
      state.setLoadout = { ...this.snapshot.setLoadout };
      state.setEnergy = this.currentSetEnergy;
    }
    if (this.combatItemSlots !== undefined) {
      state.combatItemSlots = this.combatItemSlotsSnapshot;
      state.consumablesUsed = this.consumablesUsed;
      state.combatItemActivated = this.combatItemActivatedSlots;
    }
    if (this.snapshot.combatItemOwnerId !== undefined) {
      state.combatItemOwnerId = this.snapshot.combatItemOwnerId;
    }
    if (this.snapshot.combatItemsFromBackpack) {
      state.combatItemsFromBackpack = true;
    }
    if (this.towerMechanics.size !== 0) {
      state.towerMechanics = this.towerMechanicIds;
    }
    if (this.snapshot.guixuAffixes !== undefined) {
      state.guixuAffixes = [...this.snapshot.guixuAffixes];
    }
    if (this.snapshot.guixuClearedStages !== undefined) {
      state.guixuClearedStages = this.snapshot.guixuClearedStages;
    }
    if (this.snapshot.skillIds !== undefined) {
      state.skillIds = [...this.snapshot.skillIds];
    }
    if (this.skills.length !== 0) {
      state.skills = [...this.skills];
    }
    if (this.currentModelId !== undefined) {
      state.modelId = this.currentModelId;
    }
    if (this.snapshot.nativeDyeColors !== undefined) {
      state.nativeDyeColors = [...this.snapshot.nativeDyeColors];
    }
    // Adornment tiers fit the base model; they no longer apply once the model changes.
    if (this.snapshot.adornment !== undefined && this.currentModelId === this.snapshot.modelId) {
      state.adornment = this.snapshot.adornment;
    }
    if (this.snapshot.wearingJinyi) state.wearingJinyi = true;
    if (this.snapshot.nativeWeaponAppearanceId !== undefined) {
      state.nativeWeaponAppearanceId = this.snapshot.nativeWeaponAppearanceId;
    }
    if (this.snapshot.nativeWeaponDyeColorId !== undefined) {
      state.nativeWeaponDyeColorId = this.snapshot.nativeWeaponDyeColorId;
    }
    if (this.snapshot.nativeAdorned !== undefined) {
      state.nativeAdorned = this.snapshot.nativeAdorned;
    }
    if (this.snapshot.speedRollBps !== undefined) {
      state.speedRollBps = this.snapshot.speedRollBps;
    }
    if (this.hasCultivation) {
      state.cultivation = { ...this.cultivationLevels };
    }
    return state;
  }

  abstract toState(): UnitState;
}

export class SystemUnit extends BattleUnit {
  constructor(state: SystemUnitState, mode: BattleState["mode"]) {
    super(state, "system", new DownedDefeatPolicy(), state.condition, mode);
  }

  toState(): SystemUnitState {
    const state = this.stateBase() as SystemUnitState;
    state.kind = "system";
    state.condition = this.condition as SystemUnitState["condition"];
    return state;
  }
}

export class HeroUnit extends BattleUnit {
  readonly pathId: HeroUnitState["pathId"];
  private readonly role: HeroUnitState["role"];
  private readonly abilityIds: HeroUnitState["abilityIds"];
  private readonly equipmentPassiveIds: string[] | undefined;
  private readonly equipmentRageAbilityIds: string[] | undefined;
  readonly characterId: CharacterId | undefined;
  readonly characterTier: number | undefined;
  /** Hero traits computed from tier at entry; fixed for the whole battle. */
  readonly traitEffects: NativeTraitEffects;
  characterSkillReadyRound: number | undefined;
  characterPassiveReadyRound: number | undefined;
  private readonly recalled: Map<UnitId, { round: number; abilityId: AbilityId }>;
  /** Friendship with the other heroes on this side; automatic protection uses it for its chance. */
  readonly friendships: Readonly<Record<UnitId, number>> | undefined;

  constructor(state: HeroUnitState, mode: BattleState["mode"]) {
    super(state, "hero", new DownedDefeatPolicy(), state.condition, mode);
    this.characterId = state.characterId;
    this.characterTier = state.characterTier;
    this.traitEffects = nativeTraitEffects(state.characterId, state.characterTier);
    this.characterSkillReadyRound = state.characterSkillReadyRound;
    this.characterPassiveReadyRound = state.characterPassiveReadyRound;
    this.recalled = new Map(Object.entries(state.recalledAbilities ?? {}).map(([id, entry]) => [id, { ...entry }]));
    this.friendships = state.friendships ? { ...state.friendships } : undefined;
    this.pathId = state.pathId;
    this.role = state.role;
    this.abilityIds = state.abilityIds ? [...state.abilityIds] : undefined;
    this.equipmentPassiveIds = state.equipmentPassiveIds ? [...state.equipmentPassiveIds] : undefined;
    this.guaRageBonusBps = equipmentPassiveRuntime(this.equipmentPassiveIds).guaRageBonusBps ?? 0;
    this.equipmentRageAbilityIds = state.equipmentRageAbilityIds
      ? [...state.equipmentRageAbilityIds]
      : undefined;
  }

  override activeStarBurst(round: number): string | undefined {
    return this.starBurstRound === round ? `${this.sectId}/${this.pathId}` : undefined;
  }

  toState(): HeroUnitState {
    // Assign field by field on the base state, matching the fields and order of the spread form.
    const state = this.stateBase() as HeroUnitState;
    state.kind = "hero";
    state.condition = this.condition as HeroUnitState["condition"];
    if (this.sectId !== undefined) state.sectId = this.sectId;
    if (this.pathId !== undefined) state.pathId = this.pathId;
    if (this.role !== undefined) state.role = this.role;
    if (this.abilityIds !== undefined) state.abilityIds = [...this.abilityIds];
    if (this.equipmentPassiveIds !== undefined) state.equipmentPassiveIds = [...this.equipmentPassiveIds];
    if (this.equipmentRageAbilityIds !== undefined) state.equipmentRageAbilityIds = [...this.equipmentRageAbilityIds];
    if (this.characterId !== undefined) state.characterId = this.characterId;
    if (this.characterTier !== undefined) state.characterTier = this.characterTier;
    if (this.characterSkillReadyRound !== undefined) state.characterSkillReadyRound = this.characterSkillReadyRound;
    if (this.characterPassiveReadyRound !== undefined) state.characterPassiveReadyRound = this.characterPassiveReadyRound;
    if (this.recalled.size !== 0) {
      state.recalledAbilities = Object.fromEntries([...this.recalled].map(([id, entry]) => [id, { ...entry }]));
    }
    if (this.friendships !== undefined) state.friendships = { ...this.friendships };
    return state;
  }

  /** Panel changes from character passives: Xiaoyao adds dodge, Lingsha speeds up at low HP, plus traits of native heroes and Three Realms generals. */
  override effectiveStats(): BaseStats {
    const stats = this.withNativeTraitStats(super.effectiveStats());
    // Yingfu Chixiao III (star skill 11318): adds hero level x 0.15 speed.
    if (hasSealStarSkill(this, 11318)) stats.speed += Math.floor(this.level * 0.15);
    if (this.hasStatus("spiritClaw")) stats.physicalAttack += Math.floor((this.toState().weaponPhysicalAttack ?? 0) * 0.2);
    if (this.characterId === "li-xiaoyao") {
      return { ...stats, physicalDodgeRateBps: (stats.physicalDodgeRateBps ?? 0) + XIAOYAO_DODGE_BONUS_BPS };
    }
    if (this.characterId === "han-lingsha" && this.isBelowHp(LINGSHA_LOW_HP_THRESHOLD_BPS)) {
      return { ...stats, speed: Math.floor(stats.speed * (10_000 + LINGSHA_LOW_HP_SPEED_BONUS_BPS) / 10_000) };
    }
    return stats;
  }

  private withNativeTraitStats(stats: BaseStats): BaseStats {
    const trait = this.traitEffects;
    if (!hasNativeTrait(trait)) return stats;
    const result = { ...stats };
    const add = (key: keyof BaseStats, bonus: number | undefined) => {
      if (bonus) (result as Record<string, unknown>)[key] = ((stats[key] as number | undefined) ?? 0) + bonus;
    };
    if (trait.speedBps) result.speed = Math.floor(stats.speed * (10_000 + trait.speedBps) / 10_000);
    add("sealHitBps", trait.sealHitBps);
    add("sealResistanceBps", trait.sealResistanceBps);
    add("physicalCriticalChanceBps", trait.criticalBps);
    add("magicCriticalChanceBps", trait.criticalBps);
    add("physicalDodgeRateBps", trait.dodgeBps);
    add("magicDodgeRateBps", trait.dodgeBps);
    add("healingReceivedBps", trait.healingReceivedBps);
    return result;
  }

  isBelowHp(thresholdBps: number): boolean {
    return this.isActive() && this.hp * 10_000 < this.baseStats.maxHp * thresholdBps;
  }

  /**
   * Photographic memory (guomu buwang): records the skill this enemy used on Jinxuan this round and returns whether it matches the one from last round.
   */
  recallAbility(enemyId: UnitId, abilityId: AbilityId, round: number): boolean {
    const previous = this.recalled.get(enemyId);
    this.recalled.set(enemyId, { round, abilityId });
    return previous !== undefined && previous.abilityId === abilityId && previous.round === round - 1;
  }

  /** Douzhuan Xingyi: records the blocked original skill and its temporary copied panel. */
  rememberDouturnAbility(
    abilityId: AbilityId,
    untilRound: number,
    physicalAttack: number,
    spiritualPower: number,
  ): void {
    this.starTalentBattle.wumingStarShiftCopiedAbility = {
      abilityId,
      untilRound,
      physicalAttack,
      spiritualPower,
    };
  }

  override hasDouturnAbility(abilityId: AbilityId, round: number): boolean {
    const copied = this.starTalentBattle.wumingStarShiftCopiedAbility;
    return copied?.abilityId === abilityId && copied.untilRound >= round;
  }
}

export class SummonUnit extends BattleUnit {
  readonly beastTaming: SummonUnitState["beastTaming"];
  readonly speciesId?: string;
  readonly inheritedWillBps?: number[];
  secondWindStacks: number;
  windLeverageStacks: number;
  readonly blessingUpgrades?: string[];
  starBattle?: SummonUnitState["starBattle"];
  /** Strike back once per action; not saved in snapshots. */
  recoilActionId?: string;
  volunteerUsed: boolean;
  victoryHits: number;
  snareCasts: number;
  emberHits: number;
  private readonly collectionSummonId: string | undefined;
  private readonly traits: SummonTrait[];
  private readonly explicitlyRevivable: boolean | undefined;
  private readonly ghostReviveHp: number;
  private readonly ghostReviveRounds: number | undefined;
  private abilityIds: SummonUnitState["abilityIds"];
  private skillIds: string[] | undefined;
  private currentReviveRoundsRemaining: number | undefined;

  constructor(state: SummonUnitState, mode: BattleState["mode"]) {
    const unyielding = state.skillIds?.some(id => id === "unyielding" || id === "advanced-unyielding") === true;
    const revivable = state.revivable ?? (
      state.traits.includes("summon.divineBlessing")
      || state.traits.includes("summon.delayedRevive")
      || state.skillIds?.some(id => id === "unyielding" || id === "advanced-unyielding") === true
    );
    const policy = unyielding ? new UnyieldingSummonDefeatPolicy() : state.traits.includes("summon.delayedRevive")
      ? new GhostReviveDefeatPolicy(state.ghostReviveHp, state.ghostReviveRounds)
      : state.traits.includes("summon.divineBlessing")
        ? new DivineBlessingDefeatPolicy(state.baseStats.maxHp)
        : new ExitedDefeatPolicy();
    super(state, "summon", policy, state.condition, mode, revivable);
    this.beastTaming = state.beastTaming ? structuredClone(state.beastTaming) : undefined;
    this.speciesId = state.speciesId;
    this.inheritedWillBps = state.inheritedWillBps;
    this.secondWindStacks = state.secondWindStacks ?? 0;
    this.windLeverageStacks = state.windLeverageStacks ?? 0;
    this.blessingUpgrades = state.blessingUpgrades;
    this.starBattle = state.starBattle ? { ...state.starBattle } : undefined;
    this.volunteerUsed = state.volunteerUsed ?? false;
    this.victoryHits = state.victoryHits ?? 0;
    this.snareCasts = state.snareCasts ?? 0;
    this.emberHits = state.emberHits ?? 0;
    this.collectionSummonId = state.collectionSummonId;
    this.traits = [...state.traits];
    this.explicitlyRevivable = state.revivable;
    this.ghostReviveHp = state.ghostReviveHp;
    this.ghostReviveRounds = state.ghostReviveRounds;
    this.abilityIds = state.abilityIds ? [...state.abilityIds] : undefined;
    this.skillIds = state.skillIds ? [...state.skillIds] : undefined;
    this.currentReviveRoundsRemaining = state.reviveRoundsRemaining;
  }

  /** Taotie gains skills by evolving during battle. */
  gainSkills(skillIds: readonly string[], abilityIds: readonly AbilityId[]): void {
    this.skillIds = [...new Set([...this.skillIds ?? [], ...skillIds])];
    if (abilityIds.length) this.abilityIds = [...new Set([...this.abilityIds ?? [], ...abilityIds])];
  }

  /**
   * Summons have no down state: forced down (void guard expiry, Unyielding expiry, end of a set's undying window, and so on) resolves by the summon's own death rules:
   * with ghost skill and not taken over by Unyielding it becomes a ghost, otherwise it leaves directly; this is not lethal damage and triggers no survival effects such as divine blessing.
   */
  override forceDown(): DefeatTransition | null {
    if (!this.isActive()) return null;
    const unyielding = this.skillIds?.some(id => id === "unyielding" || id === "advanced-unyielding") === true;
    const ghost = !unyielding && (this.traits.includes("summon.delayedRevive") || this.borrowsGhost()) && !this.hasStatus("reviveBlocked");
    const transition = this.applyDefeat(ghost ? { type: "ghost", reviveRoundsRemaining: this.ghostReviveRounds ?? GHOST_REVIVE_ROUNDS } : { type: "exited" });
    this.setResource("hp", 0);
    return transition;
  }

  override effectiveStats(): BaseStats {
    const stats = super.effectiveStats();
    if (this.statuses.some(status => status.statusId === "shield" && status.standForwardSpeed)) {
      stats.speed = Math.floor(stats.speed * 1.3);
    }
    const taming = this.beastTaming;
    if (!taming) return stats;
    return { ...stats,
      physicalAttack: stats.physicalAttack + Math.floor(this.level * 0.5 + 20) * (taming.frenzyStacks ?? 0),
      physicalDefense: stats.physicalDefense + tamingDefenseBonus(this, "physical"),
      magicDefense: stats.magicDefense + tamingDefenseBonus(this, "magic"),
    };
  }

  override hasTrait(trait: SummonTrait): boolean {
    return this.traits.includes(trait);
  }

  override hasSummonSkill(skillId: string): boolean {
    return this.skillIds?.includes(skillId)
      || skillId === "advanced-ghost" && this.hasStatus("borrowedGhost")
      || skillId === "exorcism" && this.hasStatus("borrowedExorcism");
  }

  /** Temporary ghost skill: while it has the status, or after it fell into a ghost because of it, it dies and revives by ghost rules; Unyielding still takes priority, and non-revivable monsters are unchanged. */
  private borrowsGhost(): boolean {
    return this.explicitlyRevivable !== false && (this.hasStatus("borrowedGhost") || this.condition === "ghost")
      && !this.skillIds?.some(id => id === "unyielding" || id === "advanced-unyielding");
  }

  protected override activeDefeatPolicy(): DefeatPolicy {
    return this.borrowsGhost() ? new GhostReviveDefeatPolicy(this.ghostReviveHp, this.ghostReviveRounds) : super.activeDefeatPolicy();
  }

  protected override canRevive(): boolean {
    return super.canRevive() || this.borrowsGhost();
  }

  protected override reviveRoundsRemaining(): number | undefined {
    return this.currentReviveRoundsRemaining;
  }

  protected override setReviveRoundsRemaining(value: number | undefined): void {
    this.currentReviveRoundsRemaining = value;
  }

  toState(): SummonUnitState {
    // Assign field by field on the base state, matching the fields and order of the spread form.
    const state = this.stateBase() as SummonUnitState;
    state.kind = "summon";
    state.condition = this.condition as SummonUnitState["condition"];
    state.traits = [...this.traits];
    if (this.speciesId) state.speciesId = this.speciesId;
    if (this.secondWindStacks) state.secondWindStacks = this.secondWindStacks;
    if (this.blessingUpgrades) state.blessingUpgrades = this.blessingUpgrades;
    if (this.starBattle) state.starBattle = { ...this.starBattle };
    if (this.volunteerUsed) state.volunteerUsed = true;
    if (this.windLeverageStacks) state.windLeverageStacks = this.windLeverageStacks;
    if (this.victoryHits) state.victoryHits = this.victoryHits;
    if (this.snareCasts) state.snareCasts = this.snareCasts;
    if (this.emberHits) state.emberHits = this.emberHits;
    if (this.inheritedWillBps) state.inheritedWillBps = this.inheritedWillBps;
    if (this.collectionSummonId !== undefined) state.collectionSummonId = this.collectionSummonId;
    state.ghostReviveHp = this.ghostReviveHp;
    if (this.ghostReviveRounds !== undefined) state.ghostReviveRounds = this.ghostReviveRounds;
    if (this.beastTaming) state.beastTaming = structuredClone(this.beastTaming);
    if (this.abilityIds !== undefined) state.abilityIds = [...this.abilityIds];
    if (this.skillIds !== undefined) state.skillIds = [...this.skillIds];
    if (this.currentReviveRoundsRemaining !== undefined) state.reviveRoundsRemaining = this.currentReviveRoundsRemaining;
    return state;
  }
}

/**
 * Account-level nascent spirit: uses the generic unit resolution and sect skill snapshot, and stays out of the summon paths for summon skill books, capture, summon control and experience.
 */
export class NascentSpiritUnit extends BattleUnit {
  private readonly abilityIds: NascentSpiritUnitState["abilityIds"];
  readonly slot: NascentSpiritUnitState["slot"];
  readonly position: NascentSpiritUnitState["position"];
  readonly spiritId: NascentSpiritUnitState["spiritId"];
  readonly quality: NascentSpiritUnitState["quality"];
  readonly beastTaming: NascentSpiritUnitState["beastTaming"];

  constructor(state: NascentSpiritUnitState, mode: BattleState["mode"]) {
    const revivable = state.revivable ?? true;
    super(state, "nascent-spirit", revivable ? new DownedDefeatPolicy() : new ExitedDefeatPolicy(), state.condition, mode, revivable);
    this.abilityIds = [...state.abilityIds];
    this.slot = state.slot;
    this.position = state.position;
    this.spiritId = state.spiritId;
    this.quality = state.quality;
    this.beastTaming = state.beastTaming ? structuredClone(state.beastTaming) : undefined;
  }

  toState(): NascentSpiritUnitState {
    const base = this.stateBase();
    return {
      ...base,
      kind: "nascent-spirit",
      condition: this.condition as NascentSpiritUnitState["condition"],
      modelId: base.modelId ?? "",
      level: this.level,
      abilityIds: [...this.abilityIds],
      slot: this.slot,
      position: this.position,
      ...(this.spiritId === undefined ? {} : { spiritId: this.spiritId }),
      ...(this.quality === undefined ? {} : { quality: this.quality }),
      ...(this.beastTaming === undefined ? {} : { beastTaming: structuredClone(this.beastTaming) }),
    };
  }
}

export function createBattleUnit(state: UnitState, mode: BattleState["mode"]): BattleUnit {
  switch (state.kind) {
    case "system":
      return new SystemUnit(state, mode);
    case "hero":
      return new HeroUnit(state, mode);
    case "summon":
      return new SummonUnit(state, mode);
    case "nascent-spirit":
      return new NascentSpiritUnit(state, mode);
  }
}

function createStatus(
  effect: Extract<AbilityEffect, { kind: "status" }>,
  sourceId: UnitId,
): StatusInstance {
  switch (effect.statusId) {
    case "sealed":
      return {
        statusId: "sealed",
        sourceId,
        remainingRounds: effect.remainingRounds,
        restriction: effect.restriction ?? "spell",
      };
    case "exorcismTower":
      return {
        statusId: "exorcismTower",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "bound":
      return {
        statusId: "bound",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damage: Math.max(0, effect.amount ?? 0),
      };
    case "thunderShock":
      return {
        statusId: "thunderShock",
        sourceId,
        remainingRounds: effect.remainingRounds,
        amount: Math.max(0, effect.amount ?? 0),
        defenseScope: "physical",
      };
    case "chaosMark":
      return {
        statusId: "chaosMark",
        sourceId,
        remainingRounds: effect.remainingRounds,
        amount: Math.max(0, effect.amount ?? 0),
        defenseScope: "magic",
      };
    case "feared":
      return {
        statusId: "feared",
        sourceId,
        remainingRounds: effect.remainingRounds,
        ...(effect.activeFromRound === undefined ? {} : { activeFromRound: effect.activeFromRound }),
      };
    case "chaosSeal":
    case "confused":
      return {
        statusId: effect.statusId,
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "guardedRushCharge":
      return {
        statusId: "guardedRushCharge",
        sourceId,
        remainingRounds: effect.remainingRounds,
        targetId: effect.targetId ?? sourceId,
      };
    case "fearOnFirstHit":
      return {
        statusId: "fearOnFirstHit",
        sourceId,
        remainingRounds: effect.remainingRounds,
        chanceBps: Math.min(10_000, Math.max(0, effect.chanceBps ?? 5_000)),
        triggeredThisRound: false,
        ...(effect.oncePerRound === true ? { oncePerRound: true } : {}),
      };
    case "deathTether":
      return {
        statusId: "deathTether",
        sourceId,
        remainingRounds: effect.remainingRounds,
        sealResistanceBps: Math.min(10_000, Math.max(0, effect.sealResistanceBps ?? 0)),
        ...(effect.nativeCurse === true ? { nativeCurse: true } : {}),
      };
    case "soulJourney":
      return {
        statusId: "soulJourney",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "poisonInfusion":
      return {
        statusId: "poisonInfusion",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "beastForm":
      return {
        statusId: "beastForm",
        sourceId,
        remainingRounds: effect.remainingRounds,
        ...(effect.physicalAttackBonusBps === undefined ? {} : {
          physicalAttackBonusBps: Math.max(0, effect.physicalAttackBonusBps),
        }),
      };
    case "beastRage":
      return {
        statusId: "beastRage",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageBonusBps: Math.max(0, effect.damageBonusBps ?? 0),
        criticalChanceBonusBps: Math.max(0, effect.criticalChanceBonusBps ?? 0),
        incomingDamageBonusBps: Math.max(0, effect.incomingDamageBonusBps ?? 0),
        sealVulnerabilityBps: Math.max(0, effect.sealVulnerabilityBps ?? 0),
      };
    case "petCommand":
      return {
        statusId: "petCommand",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageBonusBps: Math.max(0, effect.damageBonusBps ?? 0),
      };
    case "rushing":
      return {
        statusId: "rushing",
        sourceId,
        remainingRounds: effect.remainingRounds,
        stacks: Math.max(0, effect.stacks ?? 0),
        damageBonusBps: Math.max(0, effect.damageBonusBps ?? 0),
      };
    case "dragonAbyss":
      return {
        statusId: "dragonAbyss",
        sourceId,
        remainingRounds: effect.remainingRounds,
        magicAttackBonusBps: Math.max(0, effect.magicAttackBonusBps ?? 0),
      };
    case "mowangWill":
      return {
        statusId: "mowangWill",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageBonusBps: Math.max(0, effect.damageBonusBps ?? 0),
        criticalChanceBonusBps: Math.max(0, effect.criticalChanceBonusBps ?? 0),
        incomingDamageBonusBps: Math.max(0, effect.incomingDamageBonusBps ?? 0),
        sealVulnerabilityBps: Math.max(0, effect.sealVulnerabilityBps ?? 0),
      };
    case "rageSuppressed":
      return {
        statusId: "rageSuppressed",
        sourceId,
        remainingRounds: effect.remainingRounds,
        rageGainMultiplierBps: Math.min(10_000, Math.max(0, effect.rageGainMultiplierBps ?? 10_000)),
      };
    case "boneFlame":
      return {
        statusId: "boneFlame",
        sourceId,
        remainingRounds: effect.remainingRounds,
        poisonChanceBps: Math.min(10_000, Math.max(0, effect.poisonChanceBps ?? 0)),
        poisonRemainingRounds: Math.max(1, effect.poisonRemainingRounds ?? 1),
        poisonDamage: Math.max(0, effect.poisonDamage ?? 0),
      };
    case "taunted":
      return {
        statusId: "taunted",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "tauntGuard":
      return {
        statusId: "tauntGuard",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageReductionBps: Math.min(10_000, Math.max(0, effect.damageReductionBps ?? effect.amountBps ?? 0)),
      };
    case "moonEcho":
      return {
        statusId: "moonEcho",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "battlePlanning":
      return {
        statusId: "battlePlanning",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "lifeBreath":
      return {
        statusId: "lifeBreath",
        sourceId,
        remainingRounds: effect.remainingRounds,
        stacks: Math.min(LIFE_BREATH_STAR_FORCE_MAX_STACKS, Math.max(1, effect.stacks ?? 1)),
      };
    case "swordIntent":
      return {
        statusId: "swordIntent",
        sourceId,
        remainingRounds: effect.remainingRounds,
        criticalChanceBonusBps: Math.max(0, effect.criticalChanceBonusBps ?? 0),
        criticalDamageBonusBps: Math.max(0, effect.criticalDamageBonusBps ?? 0),
      };
    case "thunderSoul":
    case "flameSoul":
      {
        const maxStacks = Math.max(1, effect.maxStacks ?? 3);
        return {
          statusId: effect.statusId,
          sourceId,
          remainingRounds: Math.max(1, effect.remainingRounds),
          stacks: Math.min(maxStacks, Math.max(1, effect.stacks ?? 1)),
          damagePerLevel: Math.max(0, effect.damagePerLevel ?? 0.4),
          maxStacks,
        };
      }
    case "energyBlocked":
      if (effect.abilityId === undefined) {
        throw new Error("energyBlocked 状态需要 abilityId。");
      }
      return {
        statusId: "energyBlocked",
        sourceId,
        remainingRounds: effect.remainingRounds,
        abilityId: effect.abilityId,
        ...(effect.blocksRage === true ? { blocksRage: true } : {}),
      };
    case "attackUp":
      return {
        statusId: "attackUp",
        sourceId,
        remainingRounds: effect.remainingRounds,
        amount: effect.amount ?? 0,
        ...(effect.amountBps === undefined ? {} : {
          amountBps: Math.min(10_000, Math.max(0, effect.amountBps)),
        }),
        attackScope: effect.attackScope ?? "both",
      };
    case "attackDown":
      return {
        statusId: "attackDown",
        sourceId,
        remainingRounds: effect.remainingRounds,
        amount: effect.amount ?? 0,
        ...(effect.amountBps === undefined ? {} : {
          amountBps: Math.min(10_000, Math.max(0, effect.amountBps)),
        }),
        attackScope: effect.attackScope ?? "both",
      };
    case "defenseUp":
    case "defenseDown":
      return {
        statusId: effect.statusId,
        sourceId,
        remainingRounds: effect.remainingRounds,
        amount: effect.amount ?? 0,
        ...(effect.amountBps === undefined ? {} : {
          amountBps: Math.min(10_000, Math.max(0, effect.amountBps)),
        }),
        defenseScope: effect.defenseScope ?? "both",
      };
    case "speedUp":
      return {
        statusId: "speedUp",
        sourceId,
        remainingRounds: effect.remainingRounds,
        amount: effect.amount ?? 0,
      };
    case "accuracyDown":
      return { statusId: "accuracyDown", sourceId, remainingRounds: effect.remainingRounds, amountBps: effect.amountBps ?? 1_000 };
    case "speedDown":
      return {
        statusId: "speedDown",
        sourceId,
        remainingRounds: effect.remainingRounds,
        amount: effect.amount ?? 0,
      };
    case "healingDown":
      return {
        statusId: "healingDown",
        sourceId,
        remainingRounds: effect.remainingRounds,
        healingReceivedReductionRatio: effect.healingReceivedReductionRatio ?? 0,
      };
    case "healingReversal":
      return {
        statusId: "healingReversal",
        sourceId,
        remainingRounds: effect.remainingRounds,
        triggeredThisRound: false,
      };
    case "healingBlocked":
      return {
        statusId: "healingBlocked",
        sourceId,
        remainingRounds: effect.remainingRounds,
        healingRedirectBps: clamp(effect.healingRedirectBps ?? 0, 0, 10_000),
      };
    case "damageReduction":
      return {
        statusId: "damageReduction",
        sourceId,
        remainingRounds: effect.remainingRounds,
        ...(effect.hitsRemaining === undefined ? {} : { hitsRemaining: effect.hitsRemaining }),
        amountBps: Math.max(0, effect.amountBps ?? effect.amount ?? 0),
        damageKind: effect.damageKind,
        ...(effect.targetCannotBeCritical === true ? { targetCannotBeCritical: true } : {}),
      };
    case "danceFormation":
      return {
        statusId: "danceFormation",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageBonusBps: Math.max(0, effect.damageBonusBps ?? effect.amountBps ?? effect.amount ?? 0),
      };
    case "lingyueMoonStrike":
      return {
        statusId: "lingyueMoonStrike",
        sourceId,
        remainingRounds: effect.remainingRounds,
        criticalChanceBonusBps: Math.max(0, effect.criticalChanceBonusBps ?? 2_000),
        criticalDamageBonusBps: Math.max(0, effect.criticalDamageBonusBps ?? 3_000),
        physicalDamageBonusBps: Math.max(0, effect.physicalDamageBonusBps ?? 0),
        ambushDamageBonusBps: Math.max(0, effect.ambushDamageBonusBps ?? 0),
        ignoresRebound: effect.ignoresRebound === true,
      };
    case "lingyueMoonChain":
      return {
        statusId: "lingyueMoonChain",
        sourceId,
        remainingRounds: effect.remainingRounds,
        incomingDamageBonusBps: Math.max(0, effect.incomingDamageBonusBps ?? 0),
        sealVulnerabilityBps: Math.max(0, effect.sealVulnerabilityBps ?? 0),
        secondActionPending: effect.secondActionPending !== false,
        ...(effect.persistentAfterAction === true ? { persistentAfterAction: true } : {}),
      };
    case "lingyueMoonWind":
      return { statusId: "lingyueMoonWind", sourceId, remainingRounds: effect.remainingRounds };
    case "lingyueBaiJie":
      return {
        statusId: "lingyueBaiJie",
        sourceId,
        remainingRounds: effect.remainingRounds,
        criticalChanceBonusBps: Math.max(0, effect.criticalChanceBonusBps ?? 1_000),
      };
    case "lingyueVoidGuard":
      return {
        statusId: "lingyueVoidGuard",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageBonusBps: Math.max(0, effect.damageBonusBps ?? 1_000),
        downedRecoveryDamageBonusBps: Math.max(0, effect.downedRecoveryDamageBonusBps ?? 2_000),
        forceDownAtRoundEnd: effect.forceDownAtRoundEnd !== false,
        ...(effect.triggeredDowned === true ? { triggeredDowned: true } : {}),
      };
    case "lingyueProtection":
      return {
        statusId: "lingyueProtection",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "lingyueFoxHeart":
      return {
        statusId: "lingyueFoxHeart",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageBonusBps: Math.max(0, effect.damageBonusBps ?? 2_000),
        defenseIgnoreBps: Math.max(0, effect.defenseIgnoreBps ?? 500),
      };
    case "lingyueShieldGuard":
      return {
        statusId: "lingyueShieldGuard",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageReductionBps: Math.max(0, effect.damageReductionBps ?? effect.amountBps ?? 3_000),
        damageToHealingBps: Math.max(0, effect.damageToHealingBps ?? 0),
        alsoRecoverInjury: effect.alsoRecoverInjury === true,
      };
    case "firstAttackImmune":
      return {
        statusId: "firstAttackImmune",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "shield":
      return {
        statusId: "shield",
        sourceId,
        remainingRounds: effect.remainingRounds,
        amount: Math.max(0, effect.amount ?? 0),
      };
    case "resting":
      return {
        statusId: "resting",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "skillLocked":
      return {
        statusId: "skillLocked",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "fatigued":
      return {
        statusId: "fatigued",
        sourceId,
        remainingRounds: effect.remainingRounds,
        ...(effect.allowItems === undefined ? {} : { allowItems: effect.allowItems }),
        ...(effect.allowDefensiveCommands ? { allowDefensiveCommands: true } : {}),
      };
    case "poison":
      return {
        statusId: "poison",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damage: effect.amount ?? 0,
        poisonKind: effect.poisonKind ?? "summon",
        ...(effect.injuryBps === undefined ? {} : { injuryBps: effect.injuryBps }),
      };
    case "demonCircle":
      return {
        statusId: "demonCircle",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damage: effect.amount ?? 0,
      };
    case "spellMarked":
      return {
        statusId: "spellMarked",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damage: effect.amount ?? 0,
        damageRatioBps: Math.max(0, effect.damageRatioBps ?? 0),
        damageTakenThisRound: 0,
        onlyWhileSealed: effect.onlyWhileSealed ?? false,
        ...(effect.stacks === undefined ? {} : { stacks: Math.max(1, effect.stacks) }),
      };
    case "stealthed":
      return {
        statusId: "stealthed",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "senluo":
      return { statusId: "senluo", sourceId, remainingRounds: effect.remainingRounds };
    case "nightShadow":
      return {
        statusId: "nightShadow",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "breakAir":
      return {
        statusId: "breakAir",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "shadowAssault":
      return { statusId: "shadowAssault", sourceId, remainingRounds: effect.remainingRounds, defenseIgnoreBps: Math.max(0, effect.amountBps ?? 0) };
    case "poisonErosion":
      return { statusId: "poisonErosion", sourceId, remainingRounds: effect.remainingRounds };
    case "poisonGuard":
      return { statusId: "poisonGuard", sourceId, remainingRounds: effect.remainingRounds };
    case "venomWard":
      return {
        statusId: "venomWard",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "perception":
    case "dragonBlessingCooldown":
    case "momentum":
    case "intimidation":
    case "unyielding":
    case "stoneSkinOpening":
    case "concealmentStealth":
    case "concealmentCooldown":
    case "distantStrikeUsed":
    case "towerConfused":
    case "shieldQi":
    case "weakened":
    case "riverUpheavalCast":
    case "sacredTree":
    case "rainAbundance":
    case "thickHide":
    case "lingeringMelody":
    case "tamingLocked":
    case "soulLocked":
      return {
        statusId: effect.statusId,
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "soulBreakMagic":
    case "soulBreakShield":
    case "soulSpiritSlash":
    case "soulForceBreak":
    case "soulRevenge":
    case "soulEcho":
    case "soulGrudge":
      return {
        statusId: effect.statusId,
        sourceId,
        remainingRounds: effect.remainingRounds,
        amountBps: Math.max(0, effect.amountBps ?? 0),
        ...(effect.activeFromRound === undefined ? {} : { activeFromRound: effect.activeFromRound }),
      };
    case "setSealFocus":
      return {
        statusId: "setSealFocus",
        sourceId,
        remainingRounds: effect.remainingRounds,
        setId: "calm_focus",
        sealBonusBps: Math.max(0, effect.amountBps ?? 0),
      };
    case "setRegeneration":
      return {
        statusId: "setRegeneration",
        sourceId,
        remainingRounds: effect.remainingRounds,
        setId: "spring_radiance",
        levelMultiplier: Math.max(0, effect.amount ?? 0),
        pendingStart: true,
      };
    case "setEnergyFlow":
      return {
        statusId: "setEnergyFlow",
        sourceId,
        remainingRounds: effect.remainingRounds,
        setId: "kaleidoscope",
        amount: Math.max(0, effect.amount ?? 0),
      };
    case "setDamageBoost":
      return {
        statusId: "setDamageBoost", sourceId, remainingRounds: effect.remainingRounds,
        setId: effect.setId ?? "", damageKind: effect.damageKind,
        damageBonusBps: effect.damageBonusBps ?? 0, criticalChanceBonusBps: effect.criticalChanceBonusBps ?? 0,
      };
    case "setRecoveryBoost":
      return {
        statusId: "setRecoveryBoost",
        sourceId,
        remainingRounds: effect.remainingRounds,
        setId: "berserk_recovery",
        levelMultiplier: Math.max(0, effect.amount ?? 0),
        minimumMultiplierBps: 10_000,
        maximumMultiplierBps: 13_000,
      };
    case "setResilience":
      return {
        statusId: "setResilience",
        sourceId,
        remainingRounds: effect.remainingRounds,
        setId: "berserk_resilience",
        defenseBonusBps: Math.max(0, effect.amountBps ?? 0),
        incomingDamageReductionBps: 3_000,
        outgoingDamageReductionBps: 5_000,
      };
    case "setImmortality":
      return {
        statusId: "setImmortality",
        sourceId,
        remainingRounds: effect.remainingRounds,
        setId: "berserk_immortality",
      };
    case "setImmortalityPhase":
      return {
        statusId: "setImmortalityPhase",
        sourceId,
        remainingRounds: effect.remainingRounds,
        setId: "berserk_immortality",
      };
    case "rageTaxed":
      return {
        statusId: "rageTaxed",
        sourceId,
        remainingRounds: effect.remainingRounds,
        multiplierBps: Math.max(10_000, effect.amountBps ?? 20_000),
      };
    case "thornWard":
      return {
        statusId: "thornWard",
        sourceId,
        remainingRounds: effect.remainingRounds,
        reflectBps: Math.max(0, effect.amountBps ?? 0),
        ...(effect.maximumPerAttackerLevel === undefined ? {} : { maximumPerAttackerLevel: effect.maximumPerAttackerLevel }),
        ...(effect.damageKind === undefined ? {} : { damageKind: effect.damageKind }),
      };
    case "spellGuard":
      return {
        statusId: "spellGuard",
        sourceId,
        remainingRounds: effect.remainingRounds,
        chanceBps: Math.min(10_000, Math.max(0, effect.chanceBps ?? 0)),
      };
    case "dodgeBoost":
      return {
        statusId: "dodgeBoost", sourceId, remainingRounds: effect.remainingRounds,
        amountBps: Math.min(10_000, Math.max(0, effect.amountBps ?? 0)),
        physicalOnly: effect.physicalOnly, hitRateBonusBps: effect.hitRateBonusBps,
      };
    case "sealWeakness":
      return { statusId: "sealWeakness", sourceId, remainingRounds: effect.remainingRounds, amountBps: effect.amountBps ?? 0 };
    case "transformationRevealed":
      return { statusId: "transformationRevealed", sourceId, remainingRounds: effect.remainingRounds };
    case "clearMirror":
      return {
        statusId: "clearMirror",
        sourceId,
        remainingRounds: effect.remainingRounds,
        magicAttackBonusBps: Math.max(0, effect.amountBps ?? 0),
      };
    case "sealFocus":
      return {
        statusId: "sealFocus",
        sourceId,
        remainingRounds: effect.remainingRounds,
        sealBonusBps: Math.max(0, effect.amountBps ?? 0),
      };
    case "lifeGuard":
      return {
        statusId: "lifeGuard",
        sourceId,
        remainingRounds: effect.remainingRounds,
        amount: Math.max(0, effect.amount ?? 0),
      };
    case "counterAttack":
      return {
        statusId: "counterAttack",
        sourceId,
        remainingRounds: effect.remainingRounds,
        chanceBps: Math.min(10_000, Math.max(0, effect.chanceBps ?? 0)),
        damageMultiplierBps: Math.max(0, effect.amountBps ?? 10_000),
      };
    case "bloodDevour":
      return {
        statusId: "bloodDevour",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageIgnoreReductionBps: Math.min(10_000, Math.max(0, effect.damageIgnoreReductionBps ?? 0)),
      };
    case "goldenIron":
      return {
        statusId: "goldenIron",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageRecoveryBps: Math.min(10_000, Math.max(0, effect.damageRecoveryBps ?? 2_000)),
        noHpCost: effect.noHpCost ?? true,
      };
    case "abnormalImmune":
      return { statusId: "abnormalImmune", sourceId, remainingRounds: effect.remainingRounds };
    case "sealWard":
      return { statusId: "sealWard", sourceId, remainingRounds: effect.remainingRounds, sealResistanceBps: effect.amountBps ?? 0 };
    case "windLin":
      return {
        statusId: "windLin",
        sourceId,
        remainingRounds: effect.remainingRounds,
        sealResistanceBps: Math.max(0, effect.amountBps ?? 0),
      };
    case "sealImmune":
      return {
        statusId: "sealImmune",
        sourceId,
        remainingRounds: effect.remainingRounds,
        ...(effect.sealSectId === undefined ? {} : { sealSectId: effect.sealSectId }),
      };
    case "rageImmune":
      return {
        statusId: "rageImmune",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "physicalImmune":
      return {
        statusId: "physicalImmune",
        sourceId,
        remainingRounds: effect.remainingRounds,
        ...(effect.hitsRemaining === undefined ? {} : { hitsRemaining: Math.max(0, effect.hitsRemaining) }),
      };
    case "greatCompassion":
      return {
        statusId: "greatCompassion",
        sourceId,
        remainingRounds: effect.remainingRounds,
        healingReceivedBps: Math.max(0, effect.amountBps ?? 2_000),
      };
    case "lingXing":
      return {
        statusId: "lingXing",
        sourceId,
        remainingRounds: effect.remainingRounds,
        magicDefenseBonus: Math.max(0, effect.amount ?? 300),
      };
    case "lotusIntent":
      return {
        statusId: "lotusIntent",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "regeneration":
      return {
        statusId: "regeneration",
        sourceId,
        remainingRounds: effect.remainingRounds,
        hpAmount: Math.max(0, effect.amount ?? 0),
        injuryAmount: Math.max(0, effect.injuryAmount ?? 0),
        ...(effect.activeFromRound === undefined ? {} : { activeFromRound: effect.activeFromRound }),
      };
    case "lifeSiphon":
      return {
        statusId: "lifeSiphon",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageBps: Math.min(10_000, Math.max(0, effect.amountBps ?? 500)),
        ...(effect.damageCapPerTargetLevel === undefined ? {} : {
          damageCapPerTargetLevel: Math.max(0, effect.damageCapPerTargetLevel),
        }),
        ...(effect.healingCapPerSourceLevel === undefined ? {} : {
          healingCapPerSourceLevel: Math.max(0, effect.healingCapPerSourceLevel),
        }),
      };
    case "reviveCooldown":
      return {
        statusId: "reviveCooldown",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "transformation":
      if (effect.cardItemId === undefined || effect.modelId === undefined || effect.statModifiers === undefined) {
        throw new Error("transformation 状态需要 cardItemId、modelId 和 statModifiers。");
      }
      return {
        statusId: "transformation",
        sourceId,
        remainingRounds: effect.remainingRounds,
        cardItemId: effect.cardItemId,
        modelId: effect.modelId,
        statModifiers: { ...effect.statModifiers },
        ...(effect.transformationSkillId ? { skillId: effect.transformationSkillId } : {}),
      };
    case "mirrorFlower":
      return {
        statusId: "mirrorFlower",
        sourceId,
        remainingRounds: effect.remainingRounds,
        reflectBps: Math.min(10_000, Math.max(0, effect.reflectBps ?? effect.amountBps ?? 10_000)),
        ...(effect.randomEnemyTarget === undefined ? {} : { randomEnemyTarget: effect.randomEnemyTarget }),
      };
    case "soulErasure":
      return {
        statusId: "soulErasure",
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "divineBlessing":
      return {
        statusId: "divineBlessing",
        sourceId,
        remainingRounds: effect.remainingRounds,
        hpPercentBps: Math.min(10_000, Math.max(0, effect.hpPercentBps ?? 4_000)),
      };
    case "swordGuardian":
      return {
        statusId: "swordGuardian",
        sourceId,
        remainingRounds: effect.remainingRounds,
        triggeredThisRound: false,
      };
    case "setRageDiscount":
      return {
        statusId: "setRageDiscount",
        sourceId,
        remainingRounds: effect.remainingRounds,
        setId: "berserk_rage",
        discountBps: 4_000,
        baseCostReduction: 10,
        used: false,
      };
    case "fireThunderWeak":
    case "waterEarthWeak":
      return { statusId: effect.statusId, sourceId, remainingRounds: effect.remainingRounds, amountBps: effect.amountBps ?? 0 };
    case "magicImmune":
      return {
        statusId: "magicImmune", sourceId, remainingRounds: effect.remainingRounds,
        ...(effect.enemyOnly ? { enemyOnly: true } : {}),
      };
    case "reviveBlocked":
    case "soulSevered":
    case "banishedYin":
    case "isolated":
    case "xunfengDomain":
    case "guixuMutant":
    case "dragonGaze":
      return {
        statusId: effect.statusId,
        sourceId,
        remainingRounds: effect.remainingRounds,
      };
    case "disoriented":
      return { statusId: "disoriented", sourceId, remainingRounds: effect.remainingRounds };
    case "hunterMark":
      return {
        statusId: "hunterMark",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageTakenBonusBps: HUNTER_MARK_DAMAGE_TAKEN_BONUS_BPS,
        healingReceivedPenaltyBps: HUNTER_MARK_HEALING_PENALTY_BPS,
      };
    case "swordArray":
      return {
        statusId: "swordArray",
        sourceId,
        remainingRounds: effect.remainingRounds,
        damageReductionBps: SWORD_ARRAY_DAMAGE_REDUCTION_BPS,
      };
    case "lightSleep":
      return { statusId: "lightSleep", sourceId, remainingRounds: effect.remainingRounds };
    case "itemSealed":
      return { statusId: "itemSealed", sourceId, remainingRounds: effect.remainingRounds };
    case "qiankun":
      return { statusId: "qiankun", sourceId, remainingRounds: effect.remainingRounds };
    case "buffBlocked":
      return { statusId: "buffBlocked", sourceId, remainingRounds: effect.remainingRounds };
    case "righteousFury":
      return {
        statusId: "righteousFury",
        sourceId,
        remainingRounds: effect.remainingRounds,
        bonusBps: XIA_FURY_BONUS_BPS,
      };
  }
}

function cloneStatus(status: StatusInstance): StatusInstance {
  return { ...status };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
