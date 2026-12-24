import { PlayerError } from "../player-error";
import type { PlayerRealm } from "./world/experience-curve";
import {
  DRAGON_CHAOS_ADVANCED_SILVER, DRAGON_CHAOS_SLOT_COUNT,
  DRAGON_COMPOSE_COUNT, DRAGON_JADE_REFINE_SOUL, DRAGON_JADE_SOUL,
  DRAGON_RUNE_COLOR_LABELS, DRAGON_RUNE_EXCHANGE_SOUL, DRAGON_RUNE_SELL_SOUL, DRAGON_RUNE_SLOT_COLORS, DRAGON_RUNE_SLOT_COUNT, DRAGON_RUNES,
  DRAGON_TRIPOD_DAILY_PRACTICE, DRAGON_TRIPOD_MAX_PHASE,
  DRAGON_TRIPOD_PRACTICE_CAP, DRAGON_TRIPOD_PRACTICE_EXPERIENCE, DRAGON_TRIPOD_UNLOCK_LEVEL,
  dragonChaosLockLimit, dragonChaosResetCost, dragonPageCount, dragonRuneAttributeText, dragonRuneDefinition, dragonRuneEffectsOf,
  dragonSlotUnlockPhase, dragonSoulSkill, dragonSoulSkillConflict, dragonTripodPhaseCaps, dragonTripodPhaseExperience,
  dragonUnlockedSlotCount, rollChaosRune,
  type DragonRuneEffects, type DragonRuneSlotColor,
} from "./dragon-tripod";

/**
 * Dragon tripod (hualong ding) progression state: daily practice charges, phase unlocks, rune pages, rune compose, exchange and sale,
 * chaos rune resets, page attachment, and soul jade refining, wearing and wear. Operations mutate the state and return the notice text.
 */

export interface DragonTripodPage {
  name: string;
  slots: Record<DragonRuneSlotColor, (number | null)[]>;
  chaos: (number | null)[];
}

export interface DragonSoulJade {
  id: string;
  skillIds: [number, number];
  soul: number;
  summonId: string | null;
}

export interface DragonTripodState {
  activated: boolean;
  phase: number;
  experience: number;
  practiceCharges: number;
  /** Beijing date of the last practice charge grant. */
  chargeDay: string;
  soul: number;
  /** Owned counts of chiyan, houtu and canghai runes; one rune can be equipped on several pages at once. */
  runes: Record<string, number>;
  pages: DragonTripodPage[];
  /** Summon id to the index of its attached page. */
  attachments: Record<string, number>;
  jades: DragonSoulJade[];
  nextJadeNumber: number;
  /** After an advanced reset, waiting for the choice between the old and new runes. */
  pendingChaos: { page: number; chaos: (number | null)[] } | null;
}

export function initialDragonTripodState(): DragonTripodState {
  return {
    activated: false, phase: 0, experience: 0, practiceCharges: 0, chargeDay: "", soul: 0,
    runes: {}, pages: [], attachments: {}, jades: [], nextJadeNumber: 1,
    pendingChaos: null,
  };
}

function emptyPage(index: number): DragonTripodPage {
  return {
    name: `龙脉${index + 1}`,
    slots: { chiyan: Array(DRAGON_RUNE_SLOT_COUNT).fill(null), houtu: Array(DRAGON_RUNE_SLOT_COUNT).fill(null),
      canghai: Array(DRAGON_RUNE_SLOT_COUNT).fill(null) },
    chaos: Array(DRAGON_CHAOS_SLOT_COUNT).fill(null),
  };
}

const integer = (value: unknown, fallback = 0) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
const runeOrNull = (value: unknown) => typeof value === "number" && dragonRuneDefinition(value) ? value : null;

export function normalizeDragonTripodState(value: unknown): DragonTripodState {
  const base = initialDragonTripodState();
  if (!value || typeof value !== "object" || Array.isArray(value)) return base;
  const input = value as Partial<Record<keyof DragonTripodState, unknown>>;
  const pages = Array.isArray(input.pages) ? input.pages.map((page, index) => {
    const raw = (page ?? {}) as Partial<DragonTripodPage>;
    const result = emptyPage(index);
    if (typeof raw.name === "string" && raw.name.length > 0) result.name = raw.name.slice(0, 8);
    for (const color of DRAGON_RUNE_SLOT_COLORS) {
      result.slots[color] = result.slots[color].map((_, slot) => runeOrNull(raw.slots?.[color]?.[slot]));
    }
    result.chaos = result.chaos.map((_, slot) => runeOrNull(raw.chaos?.[slot]));
    return result;
  }) : [];
  const runes = Object.fromEntries(Object.entries((input.runes ?? {}) as Record<string, unknown>)
    .filter(([id, count]) => dragonRuneDefinition(Number(id))?.color !== "chaos" && integer(count) > 0
      && dragonRuneDefinition(Number(id)) !== undefined)
    .map(([id, count]) => [id, integer(count)]));
  const jades = Array.isArray(input.jades) ? input.jades.flatMap((jade): DragonSoulJade[] => {
    const raw = jade as Partial<DragonSoulJade>;
    if (typeof raw.id !== "string" || !Array.isArray(raw.skillIds) || raw.skillIds.length !== 2) return [];
    if (!raw.skillIds.every(id => dragonSoulSkill(id))) return [];
    return [{ id: raw.id, skillIds: [raw.skillIds[0]!, raw.skillIds[1]!], soul: integer(raw.soul),
      summonId: typeof raw.summonId === "string" ? raw.summonId : null }];
  }) : [];
  const pending = input.pendingChaos as DragonTripodState["pendingChaos"];
  return {
    activated: input.activated === true,
    phase: Math.min(DRAGON_TRIPOD_MAX_PHASE, integer(input.phase)),
    experience: integer(input.experience),
    practiceCharges: Math.min(DRAGON_TRIPOD_PRACTICE_CAP, integer(input.practiceCharges)),
    chargeDay: typeof input.chargeDay === "string" ? input.chargeDay : "",
    soul: integer(input.soul),
    runes,
    pages,
    attachments: Object.fromEntries(Object.entries((input.attachments ?? {}) as Record<string, unknown>)
      .filter(([, page]) => integer(page, -1) >= 0 && integer(page) < pages.length)
      .map(([summonId, page]) => [summonId, integer(page)])),
    jades,
    nextJadeNumber: Math.max(1, integer(input.nextJadeNumber, 1)),
    pendingChaos: pending && integer(pending.page, -1) >= 0 && Array.isArray(pending.chaos)
      ? { page: integer(pending.page), chaos: Array.from({ length: DRAGON_CHAOS_SLOT_COUNT }, (_, slot) => runeOrNull(pending.chaos[slot])) }
      : null,
  };
}

/**
 * Carryover into a season server: phase and soul jades (with their remaining soul) stay; soul, runes, practice progress and
 * attachments are cleared, and chaos runes are rerolled for the unlocked slots. Season servers grant daily practice charges too.
 */
export function seasonDragonTripodCarryover(source: DragonTripodState, randomInt: (exclusiveMaximum: number) => number): DragonTripodState {
  const state = initialDragonTripodState();
  if (!source.activated) return state;
  state.activated = true;
  state.phase = source.phase;
  state.jades = source.jades.map(jade => ({ ...jade, skillIds: [...jade.skillIds] as [number, number], summonId: null }));
  state.nextJadeNumber = source.nextJadeNumber;
  syncDragonTripodUnlocks(state, randomInt);
  return state;
}


function dayIndex(day: string): number {
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
}

/** Grant the daily practice charges for the days since the last grant, up to the cap. `today` is the Beijing date. */
export function refreshDragonTripodCharges(state: DragonTripodState, today: string): void {
  if (!state.activated) return;
  if (state.chargeDay === "") {
    state.chargeDay = today;
    state.practiceCharges = Math.min(DRAGON_TRIPOD_PRACTICE_CAP, state.practiceCharges + DRAGON_TRIPOD_DAILY_PRACTICE);
    return;
  }
  const days = dayIndex(today) - dayIndex(state.chargeDay);
  if (days <= 0) return;
  state.practiceCharges = Math.min(DRAGON_TRIPOD_PRACTICE_CAP, state.practiceCharges + days * DRAGON_TRIPOD_DAILY_PRACTICE);
  state.chargeDay = today;
}

/** After a phase change, add the pages and roll the newly unlocked chaos runes. */
export function syncDragonTripodUnlocks(state: DragonTripodState, randomInt: (exclusiveMaximum: number) => number): void {
  while (state.pages.length < dragonPageCount(state.phase)) state.pages.push(emptyPage(state.pages.length));
  const chaosCount = dragonUnlockedSlotCount("chaos", state.phase);
  for (const page of state.pages) {
    for (let slot = 0; slot < chaosCount; slot++) {
      if (page.chaos[slot] === null) page.chaos[slot] = rollChaosRune(randomInt);
    }
  }
}

export function assertDragonTripodActive(state: DragonTripodState): void {
  if (!state.activated) throw new PlayerError("尚未开启化龙鼎，请先在化龙鼎界面开启。");
}

/** Soul packs add soul to the tripod; refused before activation, so the caller keeps the item. */
export function addDragonSoul(state: DragonTripodState, soul: number): void {
  assertDragonTripodActive(state);
  state.soul += soul;
}

function pageAt(state: DragonTripodState, value: unknown): DragonTripodPage {
  const page = typeof value === "number" && Number.isSafeInteger(value) ? state.pages[value] : undefined;
  if (!page) throw new Error("请选择已解锁的龙脉。");
  return page;
}

function slotColor(value: unknown): DragonRuneSlotColor {
  if (!DRAGON_RUNE_SLOT_COLORS.includes(value as DragonRuneSlotColor)) throw new Error("龙纹槽类型只能是赤炎、厚土或沧海。");
  return value as DragonRuneSlotColor;
}

/** How many of one rune are equipped on a page. */
function usageInPage(page: DragonTripodPage, runeId: number): number {
  return DRAGON_RUNE_SLOT_COLORS.reduce((total, color) => total + page.slots[color].filter(id => id === runeId).length, 0);
}

/** Runes are shared across pages, so the count that cannot be sold is the most equipped on any one page. */
function lockedCount(state: DragonTripodState, runeId: number): number {
  return Math.max(0, ...state.pages.map(page => usageInPage(page, runeId)));
}

function addRune(state: DragonTripodState, runeId: number, quantity: number): void {
  state.runes[String(runeId)] = (state.runes[String(runeId)] ?? 0) + quantity;
}

function removeRune(state: DragonTripodState, runeId: number, quantity: number): void {
  const left = (state.runes[String(runeId)] ?? 0) - quantity;
  if (left > 0) state.runes[String(runeId)] = left;
  else delete state.runes[String(runeId)];
}

export function freeDragonRuneCount(state: DragonTripodState, runeId: number): number {
  return (state.runes[String(runeId)] ?? 0) - lockedCount(state, runeId);
}

export function dragonPageRuneIds(page: DragonTripodPage): number[] {
  return [...DRAGON_RUNE_SLOT_COLORS.flatMap(color => page.slots[color]), ...page.chaos]
    .filter((id): id is number => id !== null);
}

/** Effects of the page a summon is attached to; undefined when not attached. */
export function dragonEffectsForSummon(state: DragonTripodState, summonId: string): DragonRuneEffects | undefined {
  const page = state.attachments[summonId];
  if (page === undefined || !state.pages[page]) return undefined;
  return dragonRuneEffectsOf(dragonPageRuneIds(state.pages[page]));
}

/** The two soul skills of the jade a summon wears; empty when none. */
export function dragonSoulSkillsForSummon(state: DragonTripodState, summonId: string): readonly number[] {
  return state.jades.find(jade => jade.summonId === summonId)?.skillIds ?? [];
}

/** Soul jade wear depends on the battle kind: spar is an arena spar, wild is a field battle. */
export type DragonJadeBattleKind = "pvp" | "spar" | "pve" | "wild";
export const DRAGON_JADE_PVP_WEAR = 2;
export const DRAGON_JADE_PVE_WEAR_CHANCE = 0.1;

/**
 * Jades of fielded summons lose soul: 2 per PvP battle, 1 with a 10% chance per PvE battle; arena spars and field battles cost
 * nothing. A jade at 0 soul vanishes; returns the wearers of vanished jades.
 */
export function wearDragonJades(
  state: DragonTripodState, summonIds: readonly string[], kind: DragonJadeBattleKind, random: () => number,
): string[] {
  if (kind === "spar" || kind === "wild") return [];
  const vanished: string[] = [];
  for (const jade of [...state.jades]) {
    if (jade.summonId === null || !summonIds.includes(jade.summonId)) continue;
    const wear = kind === "pvp" ? DRAGON_JADE_PVP_WEAR : random() < DRAGON_JADE_PVE_WEAR_CHANCE ? 1 : 0;
    jade.soul = Math.max(0, jade.soul - wear);
    if (jade.soul === 0) {
      vanished.push(jade.summonId);
      state.jades.splice(state.jades.indexOf(jade), 1);
    }
  }
  return vanished;
}

export function activateDragonTripod(state: DragonTripodState, level: number, today: string): string {
  if (state.activated) throw new PlayerError("化龙鼎已经激活。");
  if (level < DRAGON_TRIPOD_UNLOCK_LEVEL) throw new PlayerError("玩家等级达到60级才能开启化龙鼎。");
  state.activated = true;
  refreshDragonTripodCharges(state, today);
  return "化龙鼎已激活，获得今日修炼次数。";
}

export function practiceDragonTripod(
  state: DragonTripodState, timesInput: unknown, level: number, realm: PlayerRealm, today: string, randomInt: (exclusiveMaximum: number) => number,
): string {
  assertDragonTripodActive(state);
  refreshDragonTripodCharges(state, today);
  const times = timesInput === undefined ? 1 : timesInput;
  if (typeof times !== "number" || !Number.isSafeInteger(times) || times < 1) throw new Error("修炼次数必须为正整数。");
  if (state.practiceCharges < times) throw new PlayerError(`修炼次数不足，当前剩余${state.practiceCharges}次。`);
  const cap = dragonTripodPhaseCaps(level, realm).breakthrough;
  if (state.phase >= cap) throw new PlayerError(`化龙鼎已达当前等级与境界的修炼上限${cap}阶。`);
  const startPhase = state.phase;
  let used = 0;
  for (; used < times && state.phase < cap; used++) {
    state.experience += DRAGON_TRIPOD_PRACTICE_EXPERIENCE;
    while (state.phase < cap) {
      const threshold = dragonTripodPhaseExperience(state.phase + 1, level, realm);
      if (state.experience < threshold) break;
      state.experience -= threshold;
      state.phase += 1;
    }
  }
  state.practiceCharges -= used;
  if (state.phase >= cap) state.experience = 0;
  syncDragonTripodUnlocks(state, randomInt);
  return state.phase > startPhase
    ? `修炼${used}次，化龙鼎升至${state.phase}阶。` : `修炼${used}次，获得${used * DRAGON_TRIPOD_PRACTICE_EXPERIENCE}点经验。`;
}

export function setDragonRune(state: DragonTripodState, message: Record<string, unknown>): string {
  assertDragonTripodActive(state);
  const page = pageAt(state, message.page);
  const color = slotColor(message.color);
  const slot = message.slot;
  if (typeof slot !== "number" || !Number.isSafeInteger(slot) || slot < 0 || slot >= DRAGON_RUNE_SLOT_COUNT) {
    throw new Error("龙纹槽位无效。");
  }
  if (dragonSlotUnlockPhase(color, slot) > state.phase) throw new PlayerError("该龙纹槽未解锁。");
  if (message.runeId === null || message.runeId === undefined) {
    page.slots[color][slot] = null;
    return "已卸下龙纹。";
  }
  const rune = dragonRuneDefinition(message.runeId);
  if (!rune || rune.color === "chaos") throw new Error("请选择拥有的赤炎、厚土或沧海龙纹。");
  if (rune.color !== color) throw new PlayerError(`该龙纹槽只能放入${DRAGON_RUNE_COLOR_LABELS[color]}龙纹。`);
  const current = page.slots[color][slot];
  const usageAfter = usageInPage(page, rune.id) + (current === rune.id ? 0 : 1);
  if ((state.runes[String(rune.id)] ?? 0) < usageAfter) throw new PlayerError("该龙纹数量不足。");
  page.slots[color][slot] = rune.id;
  return `已装备${rune.name}（${dragonRuneAttributeText(rune)}）。`;
}

export function composeDragonRune(state: DragonTripodState, message: Record<string, unknown>): string {
  assertDragonTripodActive(state);
  const rune = dragonRuneDefinition(message.runeId);
  if (!rune || rune.color === "chaos") throw new Error("请选择拥有的龙纹。");
  if (rune.level >= 4) throw new PlayerError("四级龙纹已是最高等级。");
  if (freeDragonRuneCount(state, rune.id) < DRAGON_COMPOSE_COUNT) throw new PlayerError(`需要${DRAGON_COMPOSE_COUNT}枚未装备的相同龙纹。`);
  const next = DRAGON_RUNES.find(entry => entry.color === rune.color && entry.level === rune.level + 1
    && entry.attributeType === rune.attributeType)!;
  removeRune(state, rune.id, DRAGON_COMPOSE_COUNT);
  addRune(state, next.id, 1);
  return `合成获得${next.name}（${dragonRuneAttributeText(next)}）。`;
}

export function exchangeDragonRune(state: DragonTripodState, message: Record<string, unknown>, randomInt: (exclusiveMaximum: number) => number): string {
  assertDragonTripodActive(state);
  const color = message.color as DragonRuneSlotColor;
  if (!DRAGON_RUNE_SLOT_COLORS.includes(color)) throw new Error("请选择赤炎、厚土或沧海。");
  const level = message.level as number;
  const price = DRAGON_RUNE_EXCHANGE_SOUL[level];
  if (price === undefined) throw new Error("请选择一至四级。");
  const quantity = message.quantity === undefined ? 1 : message.quantity;
  if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 1) throw new Error("兑换数量必须为正整数。");
  const cost = price * quantity;
  if (state.soul < cost) throw new PlayerError(`龙魂不足，需要${cost}龙魂。`);
  const candidates = DRAGON_RUNES.filter(rune => rune.color === color && rune.level === level);
  state.soul -= cost;
  const gained = Array.from({ length: quantity }, () => {
    const rune = candidates[randomInt(candidates.length)]!;
    addRune(state, rune.id, 1);
    return dragonRuneAttributeText(rune);
  });
  return `消耗${cost}龙魂，兑换${quantity}枚${["", "一", "二", "三", "四"][level]}级${DRAGON_RUNE_COLOR_LABELS[color]}龙纹：${gained.join("、")}。`;
}

export function sellDragonRune(state: DragonTripodState, message: Record<string, unknown>): string {
  assertDragonTripodActive(state);
  const rune = dragonRuneDefinition(message.runeId);
  if (!rune || rune.color === "chaos") throw new Error("请选择拥有的龙纹。");
  const quantity = message.quantity === undefined ? 1 : message.quantity;
  if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 1) throw new Error("出售数量必须为正整数。");
  if (freeDragonRuneCount(state, rune.id) < quantity) throw new PlayerError("已经装备的龙纹无法出售。");
  const soul = (DRAGON_RUNE_SELL_SOUL[rune.level] ?? 0) * quantity;
  removeRune(state, rune.id, quantity);
  state.soul += soul;
  return `出售${quantity}枚${rune.name}，获得${soul}龙魂。`;
}

export function smeltForDragonSoul(state: DragonTripodState, message: Record<string, unknown>): string {
  assertDragonTripodActive(state);
  const jade = state.jades.find(entry => entry.id === message.jadeId);
  if (!jade) throw new Error("请选择拥有的魂玉。");
  if (jade.summonId !== null) throw new PlayerError("请先卸下魂玉再熔炼。");
  state.jades = state.jades.filter(entry => entry !== jade);
  state.soul += jade.soul;
  return `熔炼魂玉，返还${jade.soul}龙魂。`;
}

/** Advanced resets also cost silver: `silver` is the current balance and `spendSilver` is called after the soul is paid. */
export function resetDragonChaos(
  state: DragonTripodState, message: Record<string, unknown>, randomInt: (exclusiveMaximum: number) => number,
  silver: number, spendSilver: (amount: number) => void,
): string {
  assertDragonTripodActive(state);
  if (state.pendingChaos) throw new PlayerError("请先选择保留上次高级重置的结果。");
  const pageIndex = message.page as number;
  const page = pageAt(state, pageIndex);
  const unlocked = dragonUnlockedSlotCount("chaos", state.phase);
  if (unlocked === 0) throw new PlayerError("化龙鼎达到三阶后解锁混沌龙纹重置。");
  const locked = Array.isArray(message.lockedSlots) ? [...new Set(message.lockedSlots)] : [];
  if (!locked.every(slot => typeof slot === "number" && Number.isSafeInteger(slot) && slot >= 0 && slot < unlocked)) {
    throw new PlayerError("只能锁定已解锁的混沌龙纹。");
  }
  const lockLimit = dragonChaosLockLimit(unlocked);
  if (locked.length > lockLimit) throw new PlayerError(`拥有${unlocked}个混沌龙纹时最多只能锁定${lockLimit}个。`);
  const advanced = message.advanced === true;
  const cost = dragonChaosResetCost(locked.length);
  if (state.soul < cost) throw new PlayerError(`重置所需龙魂不足，需要${cost}龙魂。`);
  if (advanced && silver < DRAGON_CHAOS_ADVANCED_SILVER) {
    throw new PlayerError(`高级重置需要${DRAGON_CHAOS_ADVANCED_SILVER}两银两。`);
  }
  const rolled = page.chaos.map((id, slot) => slot < unlocked && !locked.includes(slot) ? rollChaosRune(randomInt) : id);
  state.soul -= cost;
  if (advanced) {
    spendSilver(DRAGON_CHAOS_ADVANCED_SILVER);
    state.pendingChaos = { page: pageIndex, chaos: rolled };
    return "高级重置完成，请选择保留原属性或新属性。";
  }
  page.chaos = rolled;
  return "混沌龙纹已重置。";
}

export function resolveDragonChaos(state: DragonTripodState, message: Record<string, unknown>): string {
  assertDragonTripodActive(state);
  const pending = state.pendingChaos;
  if (!pending) throw new PlayerError("没有等待选择的高级重置结果。");
  if (typeof message.accept !== "boolean") throw new Error("请选择保留新属性或原属性。");
  if (message.accept) pageAt(state, pending.page).chaos = pending.chaos;
  state.pendingChaos = null;
  return message.accept ? "已保留新的混沌龙纹属性。" : "已保留原混沌龙纹属性。";
}

/** `summon` is the owned summon named by message.summonId. */
export function attachDragonPage(state: DragonTripodState, message: Record<string, unknown>, summon: { id: string; name: string }): string {
  assertDragonTripodActive(state);
  if (message.page === null) {
    delete state.attachments[summon.id];
    return `${summon.name}已取消龙脉附体。`;
  }
  const page = pageAt(state, message.page);
  if (dragonPageRuneIds(page).length === 0) throw new PlayerError(`${page.name}没有装备龙纹，无法附体。`);
  state.attachments[summon.id] = message.page as number;
  return `${summon.name}已附体${page.name}，属性立即生效。`;
}

export function refineDragonJade(state: DragonTripodState, message: Record<string, unknown>): string {
  assertDragonTripodActive(state);
  const ids = message.skillIds;
  if (!Array.isArray(ids) || ids.length !== 2 || ids[0] === ids[1]) throw new Error("请选择2个不同的魂技。");
  const skills = ids.map(id => dragonSoulSkill(id));
  if (skills.some(skill => !skill)) throw new Error("请选择有效的魂技。");
  for (const skill of skills) {
    if (skill!.unlockPhase > state.phase) throw new PlayerError(`${skill!.name}需要化龙鼎${skill!.unlockPhase}阶解锁。`);
  }
  const conflict = dragonSoulSkillConflict(skills[0]!.id, skills[1]!.id);
  if (conflict) throw new Error(conflict);
  if (state.soul < DRAGON_JADE_REFINE_SOUL) throw new PlayerError("龙魂不足，无法炼化。");
  state.soul -= DRAGON_JADE_REFINE_SOUL;
  const jade: DragonSoulJade = {
    id: `jade-${state.nextJadeNumber++}`, skillIds: [skills[0]!.id, skills[1]!.id], soul: DRAGON_JADE_SOUL, summonId: null,
  };
  state.jades.push(jade);
  return `炼化获得魂玉（${skills[0]!.name}、${skills[1]!.name}）。`;
}

/** The wearer can be a summon or a nascent spirit (keyed by its own id); a jade hangs on one wearer at a time. */
export function equipDragonJadeOn(state: DragonTripodState, summon: { id: string; name: string }, jadeId: unknown): string {
  assertDragonTripodActive(state);
  const message = { jadeId };
  const worn = state.jades.find(jade => jade.summonId === summon.id);
  if (message.jadeId === null) {
    if (!worn) throw new PlayerError(`${summon.name}没有佩戴魂玉。`);
    worn.summonId = null;
    return `已卸下${summon.name}的魂玉。`;
  }
  const jade = state.jades.find(entry => entry.id === message.jadeId);
  if (!jade) throw new Error("请选择拥有的魂玉。");
  if (worn && worn !== jade) worn.summonId = null;
  jade.summonId = summon.id;
  return `${summon.name}佩戴了魂玉。`;
}
