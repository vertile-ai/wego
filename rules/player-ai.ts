import { COMBAT_CONSUMABLE_SLOT_COUNT, combatItemSlotBlocked, getInventoryItem } from "./inventory";
import { isRescuePet, needsPetSupport, petJob } from "./summon-plan";
import { getAbility } from "./abilities";
import { canPayAbilityCost } from "./ability-availability";
import { canChoose, flattenEffects, healthRatio, isDamaging, oppositeSide, summonExceptions } from "./ai-core";
import { expectedDamagePerTarget, VALUED_FORMULAS } from "./support-value";
import { rankedDecisions } from "./round-sim";
import { medicineHpGain, sealedUnit, type TacticalAiOptions, type TacticalOrderDecision } from "./tactical-ai";
import type { AbilityDefinition, BattleEvent, BattleState, RoundOrders, SideId, UnitState } from "./types";

/**
 * Player-side behavior tree: the autoplay driver uses it on the development test server to issue commands for
 * our heroes and summons, replacing auto battle.
 * Each unit's candidate commands come from the team ranking of the tactical player `tactical-ai.ts` (revive,
 * feed medicine, unseal, seal, guard, attack, defend, each with a reason).
 * The tree only decides which category to pick from the candidates: heroes walk one tree per build role
 * (physical, magic, sealer, healing support, offensive support), all read from skill data.
 * Damage by sealers and supports comes last, mainly fixed-damage area attacks. Only mainstream special skills
 * are used; when to drink wine follows how many medicine slots the team can still open. Summons have one tree;
 * slow shield pets use the shield-pet tree.
 * Whatever the tree does not pick follows the tactical player's ranking.
 * The tree's first choice is then passed to the tactical player for team coordination; see `planPlayerDecisions`.
 * Nodes are the same as in the monster behavior tree: selector, condition, action.
 */

export interface PlayerDecision {
  order: RoundOrders[number];
  /** Human-readable reason (Chinese): which branch was taken and what was used. */
  reason: string;
}

interface Context {
  state: BattleState;
  actor: UnitState;
  /** All candidates of this unit, by tactical priority from high to low. */
  candidates: TacticalOrderDecision[];
  allies: UnitState[];
  enemies: UnitState[];
  /** HP our side lost over the last two rounds; empty when unknown. */
  recentDamage?: number;
  /** False when the caller forbids items; the wine and feeding nodes read the item bar themselves, so they must check it. */
  allowItems: boolean;
}

type Node = (context: Context) => PlayerDecision | undefined;
type Match = (candidate: TacticalOrderDecision, context: Context) => boolean;

/** Selector: tries children in order and takes the first that yields a command. */
function select(...nodes: Node[]): Node {
  return (context) => {
    for (const node of nodes) {
      const decision = node(context);
      if (decision) return decision;
    }
    return undefined;
  };
}

/** Condition: walks the child only when the condition holds. */
function when(condition: (context: Context) => boolean, node: Node): Node {
  return (context) => condition(context) ? node(context) : undefined;
}

/**
 * The tree only reorders candidates the tactical player rates about equally good: candidates this far below the
 * unit's top score are never chosen, so that "should cast a group spell" does not override urgent things the
 * tactical player already weighed, such as restoring mana, emergency defense, or keeping a monster alive in Zhenmo.
 */
const PRIORITY_BAND = 1_500;

/** Action: takes the first candidate that meets the condition and is within the score band; target collisions with others are handled later by team coordination. */
function take(match: Match, label: string, band = PRIORITY_BAND): Node {
  return (context) => {
    const floor = context.candidates[0]!.priority - band;
    const found = context.candidates.find((candidate) => candidate.priority >= floor && match(candidate, context));
    return found ? { order: found.order, reason: `${label}：${found.reason}` } : undefined;
  };
}

/** Action: defend, the fallback that is always possible. */
function defend(reason: string): Node {
  return ({ actor }) => ({ order: { actorId: actor.id, abilityId: "defend" }, reason });
}

// ---------- Candidate classification: all read from skill and item data ----------

function ability(candidate: TacticalOrderDecision): AbilityDefinition | undefined {
  const id = candidate.order.abilityId;
  return id === "useItem" || id === "callSummon" ? undefined : getAbility(id);
}

function medicine(state: BattleState, candidate: TacticalOrderDecision) {
  if (candidate.order.abilityId !== "useItem" || candidate.order.itemSlot === undefined) return undefined;
  const actor = state.units[candidate.order.actorId];
  const owner = actor?.combatItemOwnerId ? state.units[actor.combatItemOwnerId] : actor;
  const slot = (owner?.combatItemSlots ?? actor?.combatItemSlots)?.[candidate.order.itemSlot];
  const effect = slot ? getInventoryItem(slot.itemId).combatEffect : undefined;
  return effect?.kind === "medicine" ? effect : undefined;
}

function targets(candidate: TacticalOrderDecision, context: Context): UnitState[] {
  return (candidate.order.targetIds ?? []).map((id) => context.state.units[id]).filter((unit): unit is UnitState => unit !== undefined);
}

function hasStatus(unit: UnitState, statusId: string): boolean {
  return unit.statuses.some((status) => status.statusId === statusId);
}

/** Statuses the skill applies to targets (excluding self). */
function targetStatuses(definition: AbilityDefinition): string[] {
  return flattenEffects(definition.effect).flatMap((effect) => effect.kind === "status" && effect.applyTo !== "source" ? [effect.statusId] : []);
}

/** Statuses the skill applies to the caster. */
function selfStatuses(definition: AbilityDefinition): string[] {
  return flattenEffects(definition.effect).flatMap((effect) => effect.kind === "status" && effect.applyTo === "source" ? [effect.statusId] : []);
}

/** Revive: revive medicine, or revive skills such as yangshou weijin (which also raises the target's physical attack and slightly lowers its physical defense). */
const revive: Match = (candidate, context) => medicine(context.state, candidate)?.revive === true
  || (flattenEffects(ability(candidate)?.effect).some((effect) => effect.kind === "revive") || candidate.effects?.revive === true)
    && targets(candidate, context).some((unit) => unit.condition === "downed");

/** Unseal allies: unseal medicine, or dispel skills used on sealed allies (baijie, qingxin shu, group qingxin); seal-type statuses such as seal and confusion all count as sealed. */
// Simulated self and party cleanses can remove seals without an explicit target.
const unseal: Match = (candidate, context) => candidate.effects?.unseal === true
  || targets(candidate, context).some((unit) => unit.side === context.actor.side && sealedUnit(unit))
    && (medicine(context.state, candidate)?.cleanse === "seal" || flattenEffects(ability(candidate)?.effect).some((effect) => effect.kind === "cleanse"));

const heal: Match = (candidate) => flattenEffects(ability(candidate)?.effect).some((effect) => effect.kind === "heal")
  || candidate.effects?.heal === true;
/** Single heal (wuliang zhiyu, zhixue and other one-target heals) and group heal. */
const singleHeal: Match = (candidate, context) => heal(candidate, context) && ability(candidate)!.maximumTargets <= 1;
const groupHeal: Match = (candidate, context) => heal(candidate, context) && ability(candidate)!.maximumTargets > 1;

/** Seal: the tactical player adds a "seal:target" claim key to seal candidates. */
const seal: Match = (candidate) => candidate.claim?.startsWith("seal:") === true;

const damage: Match = (candidate) => {
  const definition = ability(candidate);
  return definition !== undefined && definition.id !== "basicAttack" && isDamaging(definition);
};

/**
 * Buffs on living allies (attack up, defense up, speed up, damage reduction), including heal-plus-buff skills
 * (luohan jinshen, mingwang zhenyu, linggua sanjie) and valuable soulFormula skills (shengsheng buxi, dahai
 * wuliang): no damage, revive or dispel.
 */
const buff: Match = (candidate) => {
  const definition = ability(candidate);
  if (definition === undefined || definition.targetSide !== "ally" || isDamaging(definition) || definition.targetConditions?.includes("downed")) return false;
  const effects = flattenEffects(definition.effect);
  return (targetStatuses(definition).length > 0 || effects.some((effect) => effect.kind === "soulFormula" && VALUED_FORMULAS.has(effect.formula))
    || candidate.effects !== undefined && !candidate.effects.revive && !candidate.effects.unseal)
    && !effects.some((effect) => effect.kind === "cleanse" || effect.kind === "revive");
};
const both = (left: Match, right: Match): Match => (candidate, context) => left(candidate, context) && right(candidate, context);
/**
 * Supports with healing: direct heals, heal plus buff, shengsheng buxi, dahai wuliang. The tactical player has
 * already ordered them on one effective-healing scale (HP equivalent); take the first.
 */
const healing: Match = (candidate, context) => heal(candidate, context)
  || flattenEffects(ability(candidate)?.effect).some((effect) => effect.kind === "soulFormula" && VALUED_FORMULAS.has(effect.formula));

/** Debuffs on enemies (shixin gu poison, dark aura taunt, zhige, xiejia, slow): no damage. */
const enemyDebuff: Match = (candidate) => {
  const definition = ability(candidate);
  return definition !== undefined && definition.targetSide === "enemy" && !isDamaging(definition) && targetStatuses(definition).length > 0;
};

/** Damage by sealers and supports: damage skills; seals that deal damage themselves (huadi weilao, zhenxie jue) do not count and are used as seals. */
const output: Match = (candidate, context) => damage(candidate, context) && !seal(candidate, context);

/** Damage with a fixed-damage part (difu wuchang suoming, xiuluo zhuihun). */
const fixedDamage: Match = (candidate, context) => output(candidate, context)
  && flattenEffects(ability(candidate)!.effect).some((effect) => effect.kind === "fixedDamage");

/** Group skills: hit several targets at once. */
const groupTarget: Match = (candidate) => (ability(candidate)?.maximumTargets ?? 1) > 1;

/**
 * Sect support: sect skills that neither attack nor seal, used on allies or self, or summoning helpers
 * (pansi ruying suixing guard and group guard, wuzhuang huaqi weijian, tianmo ninja hound, fangcun piaomiao
 * talisman, luohan jinshen, linggua sanjie, yuezhou shouyu).
 */
const sectSupport: Match = (candidate) => {
  const definition = ability(candidate);
  return definition?.sectId !== undefined && !isDamaging(definition) && !definition.targetConditions?.includes("downed")
    && (definition.targetSide === "ally" || definition.targetSide === "none");
};


/**
 * Setup: the status the skill puts on the caster is exactly the prerequisite of another of its skills (beast
 * form from shoushen futi, yunchou weiwo, chiyue poji, invisibility from kongchan zhi shu), and the caster does
 * not have it yet.
 * The tactical player already scores these candidates from skill data; the physical tree always sets up first
 * when there is no nearly dead foe to finish.
 */
const prepare: Match = (candidate, context) => {
  const definition = ability(candidate);
  if (!definition) return false;
  const owned = (context.actor.kind === "hero" ? context.actor.abilityIds ?? [] : []).map(getAbility);
  return selfStatuses(definition).some((statusId) => !hasStatus(context.actor, statusId)
    && owned.some((entry) => entry.id !== definition.id && entry.requiresStatus === statusId));
};

/** Payoff: with the prerequisite status, use the skill that depends on it (combo in beast form, backstab while invisible). */
const cashIn: Match = (candidate, context) => {
  const required = ability(candidate)?.requiresStatus;
  return required !== undefined && hasStatus(context.actor, required) && damage(candidate, context);
};

/** Self field buffs (longyuan, piaomiao talisman) not yet on the caster. */
const selfField: Match = (candidate, context) => {
  const definition = ability(candidate);
  return definition !== undefined && definition.id !== "defend" && definition.targetSide === "none" && !isDamaging(definition)
    && selfStatuses(definition).some((statusId) => !hasStatus(context.actor, statusId));
};

const item: Match = (candidate) => candidate.order.abilityId === "useItem";

/** In the top-up phase (keeping a monster alive in Zhenmo), the heal, mana, revive, summon and seal-the-kept-monster actions the tactical player marked. */
const refill: Match = (candidate) => candidate.refill === true;

/** Switch to a magic pet when the boss is physically immune or the physical summon cannot hurt the remaining enemies. */
const summonSwap: Match = (candidate) => candidate.summonSwap === true;

// ---------- Situation conditions ----------

/** Critical only counts heroes: summons are often low, and counting them would make supports single-heal summons all battle; the hurt count does include summons. */
const lowestHero = ({ allies }: Context) => Math.min(1, ...allies.filter((unit) => unit.kind === "hero" && unit.condition === "active").map(healthRatio));
const lowestAlly = ({ allies }: Context) => Math.min(1, ...allies.filter((unit) => unit.condition === "active").map(healthRatio));
const critical = (context: Context) => lowestHero(context) <= 0.35;
/** Below 80% counts as hurt: heal while anyone is hurt; top up statuses only when the whole team is at 80% or more. */
const HURT_LINE = 0.8;
const anyBelowEight = (context: Context) => lowestAlly(context) < HURT_LINE;
// ---------- Heroes: four roles ----------

/** Niepan chongsheng: nearly empties the caster; cast only when at least three of the other four heroes are down. */
const PHOENIX_ID = "rage_phoenix_return";
const PHOENIX_DOWNED = 3;
const phoenix: Node = ({ state, actor, allies }) => {
  if (actor.kind !== "hero" || !(actor.abilityIds ?? []).includes(PHOENIX_ID)) return undefined;
  const definition = getAbility(PHOENIX_ID);
  const downed = allies.filter((unit) => unit.kind === "hero" && unit.id !== actor.id && unit.condition === "downed");
  if (downed.length < PHOENIX_DOWNED || !canChoose(actor, definition)
    || !canPayAbilityCost(actor, definition, state)) return undefined;
  return { order: { actorId: actor.id, abilityId: PHOENIX_ID, targetIds: downed.map((unit) => unit.id) },
    reason: `涅槃重生：${downed.length} 名队友倒地` };
};

const replacePet: Node = context => {
  const { state, actor, candidates, enemies } = context;
  const call = candidates.find(candidate => candidate.summonCall);
  if (!call) return undefined;
  const { rescue, finish } = summonExceptions(Object.values(state.units), actor.side);
  if (rescue) {
    const urgent = phoenix(context) ?? take(revive, "紧急拉人", Infinity)(context);
    if (urgent) return urgent;
  }
  // In PvP the opponent's HP is normally hidden.
  if (finish && state.mode === "pve" && !call.refill) {
    const lethal = candidates.find(candidate => {
      const skill = ability(candidate);
      return skill && isDamaging(skill) && expectedDamagePerTarget(actor, skill, enemies) >= enemies[0]!.hp;
    });
    if (lethal) return { order: lethal.order, reason: "预计可击倒最后一名敌人" };
  }
  return { order: call.order, reason: call.reason };
};

const teamDuties = select(
  replacePet,
  phoenix,
  take(revive, "拉人"),
  take(unseal, "解封"),
  // Switching to a magic pet does not preempt critical healing: when a hero is critical, do not switch this round.
  when((context) => !critical(context), take(summonSwap, "换法宠")),
  take(refill, "补状态"),
);

/** When about to fall, take medicine or heal self first, so the next round does not knock the unit out. */
const selfRescue = when(({ actor }) => healthRatio(actor) <= 0.35, take((candidate, context) => (item(candidate, context) || heal(candidate, context))
  && targets(candidate, context).some((unit) => unit.id === context.actor.id), "自救"));

/** A nearly dead enemy can be finished: attack first instead of setting up a status (matches the tactical player's finishing check). */
const finishing = ({ enemies }: Context) => enemies.some((unit) => healthRatio(unit) <= 0.35);

/**
 * Physical: pay off when carrying the prerequisite status (combo bite in beast form, counter-defense after
 * yunchou weiwo, gushen under chiyue, backstab while invisible); set up first (shoushen futi, yunchou weiwo,
 * chiyue poji) when there is no nearly dead foe to finish.
 * Who to hit and whether to use area or single-target attacks is up to the tactical player: it ranks by the
 * focus target, how many nearly dead foes it can finish along the way, and expected damage per target. It also
 * orders ultimates that cause fatigue, such as tiance sweep and wanshou frenzy combo, by finishing chances and
 * remaining status rounds.
 */
const physicalTree = select(
  teamDuties,
  selfRescue,
  take(cashIn, "兑现"),
  when((context) => !finishing(context), take(prepare, "铺垫")),
);

/** Magic: longgong first opens self field buffs such as longyuan, then deals damage; targets and group vs. single spells are ranked by the tactical player. */
const spellTree = select(
  teamDuties,
  selfRescue,
  take(selfField, "场地增益"),
);

// ---------- Special skills: mainstream only ----------

/** Special skills kept out of the tree: low damage or unhelpful (luanren zhan, po-x stances), unused revive and single heal (huisheng zhi shu, yuming jue). */
const UNUSED_SPECIALS = new Set([
  "chaotic_blade", "nether_slash", "mana_break",
  "strength_break", "magic_break", "endurance_break", "vitality_break", "agility_break",
  "life_wound", "mana_wound", "life_return", "heal_life",
].map((id) => `rage_${id}`));
/** Special skills used only in player-vs-player battles: moyin shexin (suppresses rage), shimo. */
const PVP_ONLY_SPECIALS = new Set(["rage_tax", "mana_drain"].map((id) => `rage_${id}`));

/**
 * Mainstream special skills that drinking wine saves rage for: mainly single-target buffs (inspire, guard,
 * haste), unseal, tianjiang ganlin, enemy debuffs (zhige, xiejia, slow), and the damage special skills of damage
 * sects (bengshan liedi, wushuang lianji, wulei lianzhu, fenghuo liancheng, yizhan yangzhan, lifesteal).
 * Niepan chongsheng has harsh conditions and is not saved for; moyin shexin and shimo count only in
 * player-vs-player battles.
 */
const WINE_TARGET_SPECIALS = new Set([
  "incite", "guard", "haste",
  "clear_mind", "calm_mind", "group_clear_mind", "group_calm_mind", "group_rainfall",
  "ceasefire", "group_ceasefire", "armor_break", "group_armor_break", "slow", "group_slow",
  "mountain_rend", "unmatched_combo", "thunder_punish", "beacon_barrage", "battle_sustain", "blood_drain",
  "rage_tax", "mana_drain",
].map((id) => `rage_${id}`));

function specialAllowed(state: BattleState, abilityId: string): boolean {
  return !UNUSED_SPECIALS.has(abilityId) && (state.mode === "pvp" || !PVP_ONLY_SPECIALS.has(abilityId));
}

/** Special skill: equipment divine skill, paid with rage. */
const special: Match = (candidate) => candidate.order.abilityId.startsWith("rage_");

/**
 * When to drink wine follows how many medicine slots the team can still open; the more remain, the earlier it drinks:
 * eight or more left, drink once the main job (seal, revive and heal, debuff) is done; six or more, after healing
 * but before buffs and medicine;
 * four or more, only when there is truly nothing to do; fewer, leave slots for medicine and only drink from slots
 * already opened.
 */
const WINE_EARLY_FREE_SLOTS = 8;
const WINE_MID_FREE_SLOTS = 6;
const WINE_IDLE_FREE_SLOTS = 4;

/** Highest rage cost among the unit's usable mainstream special skills; damage by sealers and supports comes last, so it does not save for damage special skills. */
function topRageCost(state: BattleState, actor: UnitState): number {
  const ids = (actor.kind === "hero" ? actor.abilityIds ?? [] : []).filter((id) => WINE_TARGET_SPECIALS.has(id) && specialAllowed(state, id));
  return Math.max(0, ...ids.map(getAbility)
    .filter((definition) => !(actor.kind === "hero" && (actor.role === "control" || actor.role === "support") && isDamaging(definition)))
    .map((definition) => definition.rageCost ?? 0));
}

/**
 * Drink wine: when rage is short of the most expensive mainstream special skill the unit has, drink wine with no
 * side effect (zhenlu wine) to build rage; never shedan wine or zuisheng mengsi. Kept separate from casting
 * special skills, each with its own ordering.
 * minimumFree is the number of medicine slots the team must still be able to open for this node, set by its
 * position in the tree. Slots the team already opened are used first; when there is truly nothing to do
 * (minimumFree is the idle level), opened slots can be used regardless of remaining slots.
 */
function drinkWine(minimumFree: number): Node {
  return ({ state, actor, allowItems }) => {
    if (!allowItems) return undefined;
    const target = topRageCost(state, actor);
    if (actor.kind !== "hero" || actor.rage >= target || !actor.combatItemSlots || !canChoose(actor, getAbility("useItem"))) return undefined;
    const ownerId = actor.combatItemOwnerId ?? actor.id;
    const owners = Object.values(state.units).filter((unit) => unit.side === actor.side && unit.combatItemOwnerId === undefined);
    const activated = state.units[ownerId]?.combatItemActivated ?? [];
    const free = COMBAT_CONSUMABLE_SLOT_COUNT - activated.length;
    const idle = minimumFree <= WINE_IDLE_FREE_SLOTS;
    const slots = actor.combatItemSlots.flatMap((slot, itemSlot) => {
      const effect = slot && slot.quantity > 0 ? getInventoryItem(slot.itemId).combatEffect : undefined;
      return effect?.kind === "wine" && !effect.defenseDown && !effect.frenzy && !combatItemSlotBlocked(ownerId, owners, itemSlot)
        && (free >= minimumFree || idle && activated.includes(itemSlot)) ? [itemSlot] : [];
    }).sort((left, right) => Number(activated.includes(right)) - Number(activated.includes(left)));
    if (slots.length === 0) return undefined;
    return { order: { actorId: actor.id, abilityId: "useItem", targetIds: [actor.id], itemSlot: slots[0]! },
      reason: `喝酒：本组还能启用 ${free} 格，愤怒 ${actor.rage}，攒到 ${target} 放特技` };
  };
}

// ---------- Sealers and supports ----------

/**
 * Damage by sealers and supports comes after everything else: mainly fixed-damage area attacks, then
 * fixed-damage single-target, other area attacks, other damage skills.
 */
const lastOutput = (role: string) => select(
  take(both(fixedDamage, groupTarget), `${role}没事做，固定伤害群伤`, Infinity),
  take(fixedDamage, `${role}没事做，固定伤害`, Infinity),
  take(both(output, groupTarget), `${role}没事做，群伤`, Infinity),
  take(output, `${role}没事做，输出`, Infinity),
);

/** Special skills that do not attack (buffs, unseal, tianjiang ganlin, enemy debuffs). */
const supportSpecial: Match = (candidate, context) => special(candidate, context) && !output(candidate, context);

/** When a sealer or support has truly nothing to do: cast an available special skill, then drink wine at the idle level, then deal damage, finally defend. */
const idle = (role: string) => select(
  take(supportSpecial, "特技", Infinity),
  drinkWine(WINE_IDLE_FREE_SLOTS),
  lastOutput(role),
  defend(`防御：${role}没有要做的事，也没有输出技能`),
);

// ---------- Supports and sealers acting when the threat is low ----------

/**
 * Calm score (deterministic; higher means lower threat):
 * - living enemies on the field: 4 or more 0 points, 3 gives 1, 2 gives 2, 1 gives 3;
 * - HP our side lost in the last two rounds as a share of our total max HP (per round): <=5% +2, <=10% +1,
 *   >=20% -1; no change when unknown.
 */
export function calmScore(context: Pick<Context, "allies" | "enemies" | "recentDamage">): number {
  const count = context.enemies.length;
  const countScore = count >= 4 ? 0 : count === 3 ? 1 : count === 2 ? 2 : count === 1 ? 3 : 0;
  if (context.recentDamage === undefined) return countScore;
  const totalHp = context.allies.reduce((sum, unit) => sum + unit.baseStats.maxHp, 0);
  if (totalHp <= 0) return countScore;
  const perRound = context.recentDamage / 2 / totalHp;
  const damageScore = perRound <= 0.05 ? 2 : perRound <= 0.1 ? 1 : perRound >= 0.2 ? -1 : 0;
  return countScore + damageScore;
}

/** Calm score at which supports and sealers start attacking on their own. */
const CALM_OUTPUT_MIN = 3;
/** When calm but the lowest hero HP is still below this line, heal first. */
const CALM_HEAL_LINE = 0.6;
/** Candidates the tactical player ranks at least this high are urgent (tiandi hufa, healing summons, sealing the kept monster in Zhenmo) and are not overridden even when calm. */
const URGENT_PRIORITY = 9_000;

/**
 * When the threat is low, supports and sealers switch to attacking: the calmer, the more non-damage candidates
 * can be overridden (wider score band); at calm 5 or more there is no band limit.
 * Damage candidates are already filtered by immunity rules in the tactical player (against physical immunity
 * only magic remains; what cannot hit is not listed); take the highest-scoring move.
 * Revive, unseal, self-rescue, critical healing, and healing heroes below 60% HP all rank ahead of it.
 */
const calmOutput = (role: string): Node => (context) => {
  const calm = calmScore(context);
  if (calm < CALM_OUTPUT_MIN || lowestHero(context) < CALM_HEAL_LINE) return undefined;
  const top = context.candidates[0]!;
  if (top.priority >= URGENT_PRIORITY && !output(top, context)) return undefined;
  const band = calm >= 5 ? Infinity : calm === 4 ? 6_000 : 3_000;
  return take(output, `威胁低（平静度 ${calm}），${role}出手打点杀目标`, band)(context);
};

/**
 * Seal: first seal enemies not yet sealed. If the boss can be sealed, focus the boss; skip seal-immune units
 * (the tactical player excludes them with the same immunity check); with two sealers, avoid the same target in
 * one round.
 * With nothing to seal, use sect support, heal, then medicine; wine is inserted between these steps by the
 * team's remaining medicine slots; deal damage only when there is nothing else to do.
 */
const controlTree = select(
  teamDuties,
  selfRescue,
  calmOutput("封印"),
  take(seal, "封印"),
  drinkWine(WINE_EARLY_FREE_SLOTS),
  take(sectSupport, "门派辅助"),
  when(anyBelowEight, take(heal, "回血")),
  drinkWine(WINE_MID_FREE_SLOTS),
  take(item, "用药"),
  idle("封印"),
);

/**
 * Healing support: after revive, unseal and self-rescue, save critical allies first; then healing (including
 * heal plus buff, shengsheng buxi, dahai wuliang), then buffs,
 * each taking the highest by the tactical player's value estimate (HP equivalent of effective healing and
 * buffs, see support-value.ts), then sect support and medicine; wine is inserted between these steps by the
 * team's remaining medicine slots; when there is truly nothing to do, special skills and wine, and damage last.
 */
const healerTree = select(
  teamDuties,
  selfRescue,
  when(critical, select(take(singleHeal, "危急治疗"), take(heal, "危急治疗"))),
  calmOutput("辅助"),
  take(healing, "回血"),
  drinkWine(WINE_EARLY_FREE_SLOTS),
  take(buff, "增益"),
  drinkWine(WINE_MID_FREE_SLOTS),
  take(sectSupport, "门派辅助"),
  take(item, "用药"),
  idle("辅助"),
);

/** Offensive support (supports without heal skills, such as difu): after revive (yangshou weijin works only on downed allies; the core voids it on living ones) and self-rescue, debuff enemies that lack the debuff, then medicine; when there is truly nothing to do, special skills and wine, and damage last. */
const offensiveSupportTree = select(
  teamDuties,
  selfRescue,
  calmOutput("辅助"),
  take(enemyDebuff, "减益"),
  drinkWine(WINE_MID_FREE_SLOTS),
  take(item, "用药"),
  idle("辅助"),
);

/** Whether the support has a heal skill (revive does not count): with one it uses the healing support tree, otherwise the offensive support tree. */
function healerSupport(actor: UnitState): boolean {
  return (actor.kind === "hero" ? actor.abilityIds ?? [] : [])
    .some((id) => flattenEffects(getAbility(id).effect).some((effect) => effect.kind === "heal") && !UNUSED_SPECIALS.has(id) && !id.startsWith("rage_"));
}

// ---------- Summons ----------

/** The summon's owner. */
function ownerOf(state: BattleState, actor: UnitState): UnitState | undefined {
  const ownerId = actor.summonOwnerId ?? actor.combatItemOwnerId;
  return ownerId ? state.units[ownerId] : undefined;
}

/** Two medicines whose actual healing differs by less than this ratio count as equally good; only then save slots: use slots the team already opened first, then medicine that stacks several per slot. */
const FEED_GAIN_TIE = 0.1;

/**
 * A summon feeds medicine to its hurt owner: actual HP raised comes first, and the medicine is chosen by the owner's injury.
 * With no injury, xuehuan dan heals the most; with injury, healing is capped by "max HP - injury", so jisheng
 * wan, which also restores injury, heals more;
 * when the injury pushes the cap almost down to current HP, only juyuan dan, which treats injury first, can
 * raise HP (actual healing is computed by `medicineHpGain` from the medicine effect and injury).
 * Slots are saved only among medicines with about equal actual healing. line is the owner HP ratio at which to
 * feed: high for shield pets, while damage pets feed only when the owner is truly critical.
 */
function feedOwner(line: number, label: string): Node {
  return ({ state, actor, allowItems }) => {
    if (!allowItems) return undefined;
    const owner = ownerOf(state, actor);
    if (!owner || owner.condition !== "active" || healthRatio(owner) > line || !actor.combatItemSlots || !canChoose(actor, getAbility("useItem"))) return undefined;
    const ownerId = actor.combatItemOwnerId ?? actor.id;
    const owners = Object.values(state.units).filter((unit) => unit.side === actor.side && unit.combatItemOwnerId === undefined);
    const activated = state.units[ownerId]?.combatItemActivated ?? [];
    const usable = actor.combatItemSlots.flatMap((slot, itemSlot) => {
      const effect = slot && slot.quantity > 0 ? getInventoryItem(slot.itemId).combatEffect : undefined;
      if (effect?.kind !== "medicine" || effect.hp === undefined || effect.revive || combatItemSlotBlocked(ownerId, owners, itemSlot)) return [];
      const gain = medicineHpGain(owner, effect, slot!.quality);
      return gain > 0 ? [{ itemSlot, gain, label: getInventoryItem(slot!.itemId).label, open: activated.includes(itemSlot), stack: slot!.quantity > 1 }] : [];
    });
    const top = Math.max(0, ...usable.map((entry) => entry.gain));
    const best = usable.filter((entry) => entry.gain >= top * (1 - FEED_GAIN_TIE))
      .sort((left, right) => Number(right.open) - Number(left.open) || Number(right.stack) - Number(left.stack) || right.gain - left.gain)[0];
    if (!best) return undefined;
    const injury = owner.injury ?? 0;
    return { order: { actorId: actor.id, abilityId: "useItem", targetIds: [owner.id], itemSlot: best.itemSlot },
      reason: `${label}：主人气血 ${Math.round(healthRatio(owner) * 100)}%${injury > 0 ? `、伤势 ${injury}` : ""}，喂${best.label}回 ${best.gain}` };
  };
}

/** Owner HP line for feeding: shield pets feed at 70%, damage pets only at 35% and mostly attack otherwise. */
const SHIELD_FEED_LINE = 0.7;
const DAMAGE_PET_FEED_LINE = 0.35;

// Fast pets restore the next action. A slow guard can revive after enemy pressure.
function rescuePetTree(state: BattleState): Node {
  return select(
    take(revive, "召唤兽拉人", Infinity),
    take(unseal, "召唤兽解封", Infinity),
    when(({ actor }) => actor.kind === "summon" && !!actor.skillIds?.includes("furnace-mastery"),
      take(candidate => medicine(state, candidate)?.tier === 3, "盾宠炉火纯青", Infinity)),
    feedOwner(SHIELD_FEED_LINE, "救援宠"),
    take(candidate => candidate.order.abilityId === "protect", "保护队友", Infinity),
    defend("等待下一次救援"),
  );
}

/** Damage pet: tops up as usual in the top-up phase; feeds medicine when the owner is critical (does not guard); the rest (exorcising ghosts, focus kills, special skill or basic attack) is ranked by the tactical player. */
const summonTree = select(
  take(refill, "补状态"),
  feedOwner(DAMAGE_PET_FEED_LINE, "召唤兽"),
);

export function isShieldPet(unit: UnitState): boolean {
  return unit.kind === "summon" && petJob(unit) === "shield";
}

function treeFor(state: BattleState, actor: UnitState): Node {
  if (isRescuePet(actor)) return rescuePetTree(state);
  if (actor.kind !== "hero") return summonTree;
  if (actor.role === "support") return healerSupport(actor) ? healerTree : offensiveSupportTree;
  if (actor.role === "control") return controlTree;
  if (actor.role === "spell") return spellTree;
  return physicalTree;
}

/**
 * Before the tactical player's team coordination, the tree picks each unit's first choice (moved to the top of
 * its candidates); afterwards the tactical player's claims, medicine bar and Zhenmo keep-alive run as usual:
 * if the first choice collides with another unit's target or medicine slot, it falls through to the unit's next
 * candidate; if the last kept monster would die, a non-attacking choice is used instead.
 * Shield pets' first choices are raised to claim first; heroes and other summons skip revives and feeding the
 * shield pet already claimed.
 * options goes to the tactical player unchanged: top-up for kept monsters in chained battles such as Zhenmo, and
 * reserve summons.
 */
export function planPlayerDecisions(state: BattleState, side: SideId, options: TacticalAiOptions = {}): PlayerDecision[] {
  const allies = Object.values(state.units).filter((unit) => unit.side === side && (unit.condition === "active" || unit.condition === "downed"));
  const enemies = Object.values(state.units).filter((unit) => unit.side === oppositeSide(side) && unit.condition === "active");
  // Reasons for tree-picked commands are keyed by command object; if it is still first after team claims, the reason names the tree branch.
  const treeChoices = new Map<TacticalOrderDecision["order"], string>();
  const reorder = (actor: UnitState, ranked: TacticalOrderDecision[]) => {
    if (ranked.length === 0) return ranked;
    // Unused special skills are removed entirely; damage by sealers and supports moves after all candidates, so fall-through reaches attacking last; damage pets feed medicine when the owner is critical and do not guard.
    const lastToOutput = actor.kind === "hero" && (actor.role === "control" || actor.role === "support");
    const context = { state, actor, candidates: ranked, allies, enemies, recentDamage: options.recentDamageTaken, allowItems: options.allowItems !== false };
    const support = needsPetSupport(state, actor);
    const usable = ranked.filter(({ order }) => specialAllowed(state, order.abilityId)
      && !(support && order.abilityId === "basicAttack"));
    const candidates = lastToOutput ? [...usable.filter((candidate) => !output(candidate, context)), ...usable.filter((candidate) => output(candidate, context))]
      : actor.kind === "summon" && !isRescuePet(actor) ? usable.filter((candidate) => candidate.order.abilityId !== "protect") : usable;
    if (candidates.length === 0) candidates.push({ order: { actorId: actor.id, abilityId: "defend" }, priority: 0, reason: "没有可用指令，防御" });
    const decision = treeFor(state, actor)({ ...context, candidates });
    if (!decision) return candidates;
    // Defend fallback, wine and summon feeding are not among the candidates; they are placed first as new candidates.
    const chosen = candidates.find((candidate) => candidate.order === decision.order)
      ?? { order: decision.order, priority: candidates[0]!.priority, reason: decision.reason };
    const relabeled = { ...chosen, reason: decision.reason, priority: chosen.priority + (isShieldPet(actor) ? SHIELD_FIRST : 0) };
    treeChoices.set(relabeled.order, relabeled.reason);
    return [relabeled, ...candidates.filter((candidate) => candidate !== chosen)];
  };
  return rankedDecisions(state, side, { ...options, reorder }).filter((candidates) => candidates.length > 0).map((candidates) => {
    const first = candidates[0]!;
    return { order: first.order, reason: treeChoices.get(first.order) ?? `战术：${first.reason}` };
  });
}

/** Claim-order bonus for shield pets' first choices: team coordination claims by first-choice score from high to low, and shield pets go before everyone. */
const SHIELD_FIRST = 100_000;

/** Total HP our side actually lost over the last `rounds` resolved rounds, for `TacticalAiOptions.recentDamageTaken`. */
export function recentDamageTaken(events: readonly BattleEvent[], state: BattleState, side: SideId, rounds = 2): number {
  let total = 0;
  for (const event of events) {
    if (event.type !== "DamageApplied" || event.round < state.round - rounds || event.round >= state.round) continue;
    if (state.units[event.targetId]?.side !== side) continue;
    total += Math.max(0, event.hpBefore - event.hpAfter);
  }
  return total;
}
