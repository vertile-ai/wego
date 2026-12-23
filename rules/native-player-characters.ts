import authoredWeaponActors from "./data/authored-weapon-actors.json";
import catalog from "./data/native-characters.json";
import { NATIVE_TRAITS, nativeTraitTierDescriptions } from "./native-character-traits";
import { MHXY_PARTNER_IDS, mhxyPartner } from "./mhxy-partners";

export const NATIVE_PLAYER_IDS = [
  "htz-0121",
  "htz-0122",
  "htz-0111",
  "htz-0112",
  "htz-0113",
  "htz-0114",
  "htz-0123",
  "htz-0124",
  "htz-0131",
  "htz-0132",
  "htz-0133",
  "htz-0134",
  "htz-0135",
  "htz-0211",
  "htz-0212",
  "htz-0213",
  "htz-0217",
  "htz-0221",
  "htz-0222",
  "htz-0223",
  "htz-0224",
  "htz-0231",
  "htz-0232",
  "htz-0233",
  "htz-0234",
  "htz-0235"
] as const;

/** Native 3D Three Realms general bodies converted to the six battle actions; they can only be unlocked for recruitment, not used as starting heroes or as others' appearance. */
export const NATIVE_NPC_RECRUIT_IDS = [
  "htz-1580",
  "htz-1615",
  "htz-1685",
  "htz-1710",
  "htz-1745",
  "htz-2066",
  "htz-2074",
  "htz-2076",
  "htz-2077",
  "htz-2078",
  "htz-2079",
  "htz-2080",
  "htz-2081",
  "htz-2082",
  "htz-2083",
  "htz-2084",
  "htz-2085",
  "htz-2086",
  "htz-2060"
] as const;

/** Partner quality from low to high: blue, purple, red, gold. Native heroes are mostly blue, with selected later or hidden heroes purple (WEGO setting); Three Realms generals are purple, red or gold by status. */
export type NativeCharacterQuality = "blue" | "purple" | "red" | "gold";
export const NATIVE_CHARACTER_QUALITY_LABELS: Readonly<Record<NativeCharacterQuality, string>> = {
  blue: "蓝色", purple: "紫色", red: "红色", gold: "金色",
};
const RECRUIT_QUALITY: Readonly<Record<(typeof NATIVE_NPC_RECRUIT_IDS)[number], NativeCharacterQuality>> = {
  "htz-1580": "purple", "htz-1615": "purple", "htz-1685": "purple", "htz-1710": "purple",
  "htz-1745": "purple", "htz-2074": "purple", "htz-2076": "purple",
  "htz-2066": "red", "htz-2077": "red", "htz-2079": "red", "htz-2080": "red",
  "htz-2082": "red", "htz-2085": "red", "htz-2086": "red", "htz-2060": "red",
  "htz-2078": "gold", "htz-2081": "gold", "htz-2083": "gold", "htz-2084": "gold",
};

/** Purple native heroes: Su Qingtu, Wen Zhichen, Bai Wuyou, Wu Yehou, Tuoba Yujing, Zi Yanran, Han Jiangxue, Shen Xingyao, Luo Qingwan. */
const PURPLE_PLAYER_IDS: ReadonlySet<string> = new Set<NativePlayerId>([
  "htz-0134", "htz-0124", "htz-0133", "htz-0135", "htz-0217", "htz-0213", "htz-0224", "htz-0232", "htz-0235",
]);

export function nativeCharacterQuality(characterId: string): NativeCharacterQuality {
  if (PURPLE_PLAYER_IDS.has(characterId)) return "purple";
  return RECRUIT_QUALITY[characterId as keyof typeof RECRUIT_QUALITY] ?? mhxyPartner(characterId)?.quality ?? "blue";
}

/** Unlock pool of character bonds: native heroes, Three Realms generals and Fantasy Westward Journey partners. */
export const NATIVE_CHARACTER_IDS: readonly NativeCharacterId[] = [...NATIVE_PLAYER_IDS, ...NATIVE_NPC_RECRUIT_IDS, ...MHXY_PARTNER_IDS];

export type CharacterRace = "human" | "demon" | "immortal";

export type NativePlayerId = (typeof NATIVE_PLAYER_IDS)[number];
/** Identity ids of Fantasy Westward Journey partners are generated from the partner table and typed with the native id prefix. */
export type NativeCharacterId = NativePlayerId | (typeof NATIVE_NPC_RECRUIT_IDS)[number] | `htz-${string}`;

/** Game character identity is separate from native resource ids; display names do not change the source identity of the originals. */
export const NATIVE_CHARACTERS = NATIVE_CHARACTER_IDS.map(id => {
  const actor = catalog.find(actor => actor.id === id)!;
  const trait = NATIVE_TRAITS[id]!;
  const passiveDescription = nativeTraitTierDescriptions(id).map((text, index) => `${index + 1}阶：${text}`).join("\n");
  return { id, name: actor.gameName!, race: actor.race as CharacterRace, passiveName: trait.name, passiveDescription };
});

export type StarterCharacterId = NativePlayerId | keyof typeof authoredWeaponActors;

export function readStarterCharacterId(value: unknown): StarterCharacterId {
  if (value === undefined) return "htz-0121";
  if (typeof value !== "string" || (!(NATIVE_PLAYER_IDS as readonly string[]).includes(value) && !Object.hasOwn(authoredWeaponActors, value))) {
    throw new Error("请选择可用的出生人物。");
  }
  return value as StarterCharacterId;
}
