import { getAbility } from "./abilities";
import { isCicadaEscape, MHXY_SUMMON_SKILLS_ENABLED } from "./mhxy-summon-skills";
import { nascentSpiritUnitId } from "./nascent-spirit-battle";
import { NASCENT_SPIRIT_CALL_LIMIT } from "./nascent-spirits";
import { canPlanBattleAction, isOrderAccepted, recordSummonUse, SUMMON_LIMIT } from "./order-validation";
import { createPlayerBattleSummon, nascentSpirit as createNascentSpiritUnit, type ScenarioNascentSpiritLoadout, type ScenarioSummonLoadout } from "./scenario";
import type { CarriedSummonLoadout } from "./summon-panel";
import type { BattleEvent, BattleState, NascentSpiritSlot, RoundOrder, RoundOrders, SideId, UnitState } from "./types";
import { PARTY_SLOTS } from "./world/roster";
import { PlayerError } from "../player-error";
import type { BattleMode } from "../battle/side";

/**
 * Reserves and mid-battle entry: summons and nascent spirits a side may call, the checks on a call, the units a call brings in,
 * relief summons, reserve summons of system characters, and the per-battle bookkeeping of who entered.
 */

/** Summon slot of each party slot, in `PARTY_SLOTS` order. */
export const SUMMON_SLOTS = ["summon-a", "summon-b", "summon-c", "summon-d", "summon-ghost"] as const;
export const NASCENT_SPIRIT_SLOTS: readonly NascentSpiritSlot[] = [1, 2];

/** Callable summons and nascent spirits of a side, locked with their attributes at battle start. */
export interface BattleReserves {
  summons: CarriedSummonLoadout[];
  nascentSpirits: ScenarioNascentSpiritLoadout[];
}

/** A nascent spirit that entered the battle; `called` is false for the default spirit that enters at the start. */
export interface NascentSpiritEntry {
  spiritId: string;
  called: boolean;
}

/** Battle fields the reserve rules read and keep up to date. */
export interface ReserveBattle {
  mode: BattleMode;
  seed: string;
  state: BattleState;
  playerSide: SideId;
  formations: Record<SideId, string>;
  /** Summons fielded by each hero this battle, the starting summon included. */
  summonUses: Record<string, number>;
  reservesBySide: Partial<Record<SideId, BattleReserves>>;
  nascentSpiritEntries: Partial<Record<SideId, NascentSpiritEntry[]>>;
  /** `side:summonId` of every summon that has fought this battle; only kept while the optional summon skills are enabled. */
  deployedPets?: Set<string>;
  /** Heroes whose relief has triggered this battle. */
  reliefUsed?: Set<string>;
  /** `side:summonId` of summons that have used Volunteer. */
  volunteerUsers?: Set<string>;
  /** Reserve summons of system characters (Yijie Taoxing's Dixing), first in first out by hero id. */
  npcSummonReserves?: Record<string, UnitState[]>;
}

/** Bookkeeping at battle start: summons already fought and summons used, where each starting summon counts once. */
export function summonEntryStart(state: BattleState): Pick<ReserveBattle, "deployedPets" | "summonUses"> {
  return {
    ...(MHXY_SUMMON_SKILLS_ENABLED ? { deployedPets: new Set(Object.values(state.units).flatMap(unit =>
      unit.kind === "summon" && unit.collectionSummonId ? [unit.side + ":" + unit.collectionSummonId] : [])) } : {}),
    summonUses: Object.fromEntries((["ours", "enemy"] as const).flatMap(side => PARTY_SLOTS.map((slot, index) => [
      `${side}-${slot}`, state.units[`${side}-${SUMMON_SLOTS[index]}`]?.kind === "summon" ? 1 : 0,
    ]))),
  };
}

export function carriedSummonsFor(battle: Pick<ReserveBattle, "reservesBySide">, side: SideId): CarriedSummonLoadout[] {
  return battle.reservesBySide[side]?.summons ?? [];
}

export function nascentSpiritsFor(battle: Pick<ReserveBattle, "reservesBySide">, side: SideId): ScenarioNascentSpiritLoadout[] {
  return battle.reservesBySide[side]?.nascentSpirits ?? [];
}

/** Applies `map` to every reserve summon of system characters. */
export function mapSummonReserves(reserves: Record<string, UnitState[]>, map: (unit: UnitState) => UnitState): Record<string, UnitState[]> {
  return Object.fromEntries(Object.entries(reserves).map(([ownerId, units]) => [ownerId, units.map(map)]));
}

/** Summons each hero of `side` could still call now, built as they would enter. */
export function playerSummonReserves(state: BattleState, side: SideId, uses: Record<string, number>, carried: ScenarioSummonLoadout[]) {
  const onField = new Set(Object.values(state.units).flatMap(unit => unit.side === side && unit.kind === "summon"
    && unit.condition !== "exited" && unit.collectionSummonId ? [unit.collectionSummonId] : []));
  const reserves: Record<string, ReturnType<typeof createPlayerBattleSummon>[]> = {};
  for (const loadout of carried) {
    const index = loadout.partyIndex;
    if (index === undefined || !loadout.id || onField.has(loadout.id)) continue;
    const owner = state.units[`${side}-${PARTY_SLOTS[index]}`];
    if (owner?.kind !== "hero" || !canPlanBattleAction(owner) || (uses[owner.id] ?? 0) >= SUMMON_LIMIT) continue;
    (reserves[owner.id] ??= []).push(createPlayerBattleSummon(loadout, `${side}-${SUMMON_SLOTS[index]}`, owner, state.mode));
  }
  return reserves;
}

/**
 * Checks summon and nascent spirit calls against the battle's reserves: the carried list, the hero each summon is assigned to,
 * and the nascent spirit loadouts. The seven-summon limit, duplicates in one batch, summons already on the field and one nascent
 * spirit per round are checked by `validateOrders`.
 */
export function validateSummonOrders(
  battle: Pick<ReserveBattle, "state" | "reservesBySide" | "nascentSpiritEntries" | "deployedPets">, side: SideId, orders: RoundOrders,
): void {
  for (const order of orders.filter(entry => entry.abilityId === "callSummon" || isCicadaEscape(entry.abilityId))) {
    const loadout = carriedSummonsFor(battle, side).find(entry => entry.id === order.summonId);
    if (!loadout || !order.summonId) throw new Error("请选择本人携带且未重复召唤的召唤兽。");
    const escape = isCicadaEscape(order.abilityId);
    if (escape && battle.deployedPets?.has(side + ":" + order.summonId)) {
      throw new PlayerError("金蝉蜕壳只能选择本场未出战的召唤兽。");
    }
    const ownerId = escape ? battle.state.units[order.actorId]!.summonOwnerId : order.actorId;
    if (ownerId !== `${side}-${PARTY_SLOTS[loadout.partyIndex ?? -1]}`) {
      throw new PlayerError("这只召唤兽没有分配给该角色，请先在召唤兽界面调整分配。");
    }
  }
  const spiritCalls = orders.filter(entry => entry.abilityId === "callNascentSpirit");
  if (spiritCalls.length === 0) return;
  const loadout = nascentSpiritsFor(battle, side).find(entry => entry.id === spiritCalls[0]!.spiritId);
  if (!loadout) throw new Error("请选择本号已开放的元神。");
  const blocked = nascentSpiritCallBlocked(battle, side, loadout);
  if (blocked) throw new Error(blocked);
}

/** Nascent spirit calls used by `side`; the default spirit entering at the start does not count. */
export function nascentSpiritCallsUsed(battle: Pick<ReserveBattle, "nascentSpiritEntries">, side: SideId): number {
  return (battle.nascentSpiritEntries[side] ?? []).filter(entry => entry.called).length;
}

/**
 * A called nascent spirit takes its own position first and the other slot if that is taken; a downed or departed spirit's slot
 * can be taken over. At most two are on the field at once.
 */
export function nascentSpiritCallSlot(
  battle: Pick<ReserveBattle, "state">, side: SideId, loadout: ScenarioNascentSpiritLoadout,
): NascentSpiritSlot | undefined {
  return [loadout.slot, loadout.slot === 1 ? 2 : 1].find(slot => {
    const occupant = battle.state.units[nascentSpiritUnitId(side, slot as NascentSpiritSlot)];
    return occupant === undefined || occupant.condition !== "active";
  }) as NascentSpiritSlot | undefined;
}

/** Why `side` cannot call this nascent spirit now, or undefined when it can. */
export function nascentSpiritCallBlocked(
  battle: Pick<ReserveBattle, "state" | "nascentSpiritEntries">, side: SideId, loadout: ScenarioNascentSpiritLoadout,
): string | undefined {
  if (nascentSpiritCallsUsed(battle, side) >= NASCENT_SPIRIT_CALL_LIMIT) return `本场已召唤${NASCENT_SPIRIT_CALL_LIMIT}次元神。`;
  if (Object.values(battle.state.units).some(unit => unit.side === side && unit.kind === "nascent-spirit"
    && unit.spiritId === loadout.id && unit.condition === "active")) return "这只元神已经在场。";
  if (nascentSpiritCallSlot(battle, side, loadout) === undefined) return "场上已有两只元神，没有空位。";
  return undefined;
}

/** Relief: in monster battles, each hero's first carried relief summon that has not fought this battle. */
export function reliefSummonsFor(
  battle: Pick<ReserveBattle, "mode" | "playerSide" | "state" | "reservesBySide" | "reliefUsed" | "deployedPets" | "summonUses">,
): Record<string, UnitState> {
  const result: Record<string, UnitState> = {};
  if (!MHXY_SUMMON_SKILLS_ENABLED || battle.mode !== "pve") return result;
  const side = battle.playerSide;
  for (const loadout of carriedSummonsFor(battle, side)) {
    const index = loadout.partyIndex ?? -1;
    const owner = battle.state.units[`${side}-${PARTY_SLOTS[index]}`];
    if (loadout.starBattle?.nature !== "relief" || owner?.kind !== "hero" || result[owner.id] || battle.reliefUsed?.has(owner.id)
      || battle.deployedPets?.has(side + ":" + loadout.id) || (battle.summonUses[owner.id] ?? 0) >= SUMMON_LIMIT) continue;
    result[owner.id] = createPlayerBattleSummon(loadout, `${side}-${SUMMON_SLOTS[index]}`, owner, battle.mode);
  }
  return result;
}

/** Units brought in by this round's summon and nascent spirit calls, by caller id. */
export function calledSummonsFor(
  battle: Pick<ReserveBattle, "mode" | "seed" | "state" | "playerSide" | "formations" | "reservesBySide" | "volunteerUsers" | "npcSummonReserves">,
  orders: RoundOrders,
): Record<string, UnitState> {
  const result: Record<string, UnitState> = {};
  for (const order of orders.filter(entry => entry.abilityId === "callNascentSpirit")) {
    const actor = battle.state.units[order.actorId];
    const loadout = nascentSpiritsFor(battle, actor?.side ?? battle.playerSide).find(entry => entry.id === order.spiritId);
    const slot = actor && loadout ? nascentSpiritCallSlot(battle, actor.side, loadout) : undefined;
    if (actor?.kind === "hero" && loadout && slot !== undefined) {
      result[actor.id] = createNascentSpiritUnit({ ...loadout, slot, position: slot === 1 ? "summon-left" : "summon-right" },
        actor.side, battle.formations[actor.side]);
    }
  }
  for (const order of orders.filter(entry => entry.abilityId === "callSummon" || isCicadaEscape(entry.abilityId))) {
    const caller = battle.state.units[order.actorId];
    const actor = isCicadaEscape(order.abilityId) ? battle.state.units[caller!.summonOwnerId!] : caller;
    if (actor?.kind !== "hero") continue;
    const reserve = battle.npcSummonReserves?.[actor.id]?.[0];
    if (reserve) {
      result[actor.id] = structuredClone(reserve);
      continue;
    }
    const carried = carriedSummonsFor(battle, actor.side).find(entry => entry.id === order.summonId);
    if (!carried) continue;
    const loadout = carried.blessedOnEntry?.({ seed: battle.seed, round: battle.state.round, side: actor.side }) ?? carried;
    const index = PARTY_SLOTS.findIndex(slot => actor.id === `${actor.side}-${slot}`);
    if (index < 0) throw new PlayerError("召唤人物没有出战位置。");
    const pet = createPlayerBattleSummon(loadout, `${actor.side}-${SUMMON_SLOTS[index]}`, actor, battle.mode);
    if (battle.volunteerUsers?.has(actor.side + ":" + pet.collectionSummonId)) pet.volunteerUsed = true;
    result[order.actorId] = pet;
  }
  return result;
}

/**
 * System characters call a reserve summon: when their own summon is down or gone and a reserve is left, this round's order
 * becomes Summon. Tianxing in the observed Tiangang battles swap in reserve Dixing this way.
 */
export function withNpcResummons(
  state: BattleState,
  side: SideId,
  reserves: Record<string, UnitState[]> | undefined,
  orders: RoundOrders,
): RoundOrders {
  if (!reserves) return orders;
  return orders.map((order) => {
    const pending = reserves[order.actorId];
    const actor = state.units[order.actorId];
    if (!pending?.length || actor?.kind !== "hero" || actor.side !== side || actor.condition !== "active") return order;
    if (getAbility(order.abilityId).effect?.kind === "starBossSkill") return order;
    const pet = state.units[pending[0].id];
    if (pet && pet.condition === "active") return order;
    const call: RoundOrder = { actorId: order.actorId, abilityId: "callSummon", targetIds: [], bossShout: order.bossShout };
    return isOrderAccepted(state, side, call) ? call : order;
  });
}

/**
 * Records who entered during a resolved round: summons that used Volunteer, heroes whose relief triggered, summons fielded
 * (counted against the summon limit, spending a system character's reserve), and called nascent spirits. Reads units from the
 * battle state before the round.
 */
export function recordRoundEntries(
  battle: Pick<ReserveBattle, "state" | "summonUses" | "nascentSpiritEntries" | "deployedPets" | "reliefUsed" | "volunteerUsers" | "npcSummonReserves">,
  events: readonly BattleEvent[],
  calledSummons: Record<string, UnitState>,
  reliefSummons: Record<string, UnitState>,
): void {
  for (const event of events) {
    if (event.type === "ActionStarted" && event.abilityId === "summon_volunteer") {
      const pet = battle.state.units[event.actorId];
      if (pet?.kind === "summon" && pet.collectionSummonId) {
        (battle.volunteerUsers ??= new Set()).add(pet.side + ":" + pet.collectionSummonId);
      }
    }
    const relief = event.type === "SummonCreated" && events.some(roll => roll.type === "ChanceRolled" && roll.checkId === "star.relief"
      && roll.success && roll.actionId === event.actionId && roll.targetId === event.sourceId);
    if (relief) (battle.reliefUsed ??= new Set()).add(event.sourceId);
    const entrants = relief ? reliefSummons : calledSummons;
    if (event.type === "SummonCreated" && recordSummonUse(event, entrants, battle.summonUses)) {
      const deployed = entrants[event.sourceId];
      if (deployed?.kind === "summon" && deployed.collectionSummonId) {
        battle.deployedPets?.add(deployed.side + ":" + deployed.collectionSummonId);
      }
      battle.npcSummonReserves?.[event.sourceId]?.shift();
    }
    const calledSpirit = event.type === "SummonCreated" ? calledSummons[event.sourceId] : undefined;
    if (event.type === "SummonCreated" && calledSpirit?.kind === "nascent-spirit" && calledSpirit.id === event.targetId && calledSpirit.spiritId) {
      (battle.nascentSpiritEntries[calledSpirit.side] ??= []).push({ spiritId: calledSpirit.spiritId, called: true });
    }
  }
}
