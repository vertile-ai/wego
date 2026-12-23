import type { CharacterId } from "./types";
import authoredWeaponActors from "./data/authored-weapon-actors.json";
import nativeEquipment from "./data/native-weapons.json";
import mhxyPartnerWeapons from "./data/mhxy-partner-weapons.json";
import { MHXY_PARTNERS, mhxyPartnerId } from "./mhxy-partners";

/**
 * Weapons are distinguished only by broad class (WEGO setting): the reference game's podao and tangdao are both
 * blades, and Fantasy Westward Journey's twin swords and greatswords are both swords.
 * The first nine classes have native items in the reference game; bows, axes, hammers, claws and ribbons appear
 * only with Fantasy Westward Journey characters; zithers and ruyi are old weapons of early heroes.
 */
export const WEAPON_KINDS = [
  "dao", "sword", "spear", "fan", "whip", "staff", "orb", "rings", "umbrella",
  "bow", "axe", "hammer", "claw", "ribbon", "qin", "ruyi",
] as const;
export type WeaponKind = (typeof WEAPON_KINDS)[number];

export const WEAPON_KIND_LABELS: Readonly<Record<WeaponKind, string>> = {
  dao: "刀", sword: "剑", spear: "枪", fan: "扇", whip: "鞭", staff: "杖", orb: "珠", rings: "环", umbrella: "伞",
  bow: "弓", axe: "斧", hammer: "锤", claw: "爪", ribbon: "飘带", qin: "琴", ruyi: "如意",
};

export type NativeWeaponKind = "dao" | "sword" | "spear" | "fan" | "whip" | "staff" | "orb" | "rings" | "umbrella";

export interface NativeWeaponRecord {
  nativeSid: number;
  weaponKind: NativeWeaponKind;
  nativeKind: number;
  requiredLevel: number | null;
  name: string;
  description?: string;
  nativeShape: number;
  icon?: string;
  iconSha256?: string;
  /** Equipment level of special weapons above level 80, overridden by the native level icon. */
  levelIcons?: Readonly<Record<string, string>>;
}

export interface NativeWeaponSpiritRecord {
  nativeSid: number;
  weaponKind: NativeWeaponKind;
  nativeKind: number;
  requiredLevel: number;
  name: string;
  nativeName: string;
  levelSource: string;
  description?: string;
  nativeShape: number;
  icon?: string;
  iconSha256?: string;
}

const nativeWeaponRows = nativeEquipment.weaponKinds as readonly {
  id: NativeWeaponKind;
  nativeKind: number;
  label: string;
}[];

export const NATIVE_WEAPON_KINDS: readonly NativeWeaponKind[] = [...new Set(nativeWeaponRows.map((row) => row.id))];
export const NATIVE_WEAPON_RECORDS = nativeEquipment.weapons as readonly NativeWeaponRecord[];
export const NATIVE_WEAPON_SPIRIT_RECORDS = nativeEquipment.spirits as readonly NativeWeaponSpiritRecord[];

/** Native items with confirmed levels; when one level has two appearances, take the one with the lower ID. */
export function nativeWeaponRecord(kind: NativeWeaponKind, requiredLevel: number): NativeWeaponRecord | undefined {
  return NATIVE_WEAPON_RECORDS.find((row) => row.weaponKind === kind
    && (row.requiredLevel === requiredLevel || row.levelIcons?.[requiredLevel] !== undefined));
}

export function nativeWeaponSpiritRecord(kind: NativeWeaponKind, requiredLevel: number): NativeWeaponSpiritRecord | undefined {
  return NATIVE_WEAPON_SPIRIT_RECORDS.find((row) => row.weaponKind === kind && row.requiredLevel === requiredLevel);
}

/** One broad class can map to several native types (blades include podao and tangdao); each native hero has a model for only one of them. */
export function nativeKindsForWeapon(kind: NativeWeaponKind): readonly number[] {
  return nativeWeaponRows.filter((entry) => entry.id === kind).map((entry) => entry.nativeKind);
}

export function nativeWeaponSpiritItemId(kind: WeaponKind, requiredLevel: number): string | undefined {
  if (!NATIVE_WEAPON_KINDS.includes(kind as NativeWeaponKind) || requiredLevel <= 0) return undefined;
  const native = nativeWeaponSpiritRecord(kind as NativeWeaponKind, requiredLevel);
  if (!native) return undefined;
  return `spirit_weapon_${native.nativeKind}_${requiredLevel}`;
}

const nativeCharacterWeapons = nativeEquipment.allowedKinds as Record<string, readonly WeaponKind[]>;

/**
 * Fantasy Westward Journey character models register their broad class by native weapon index, based on the
 * character weapon table from that game's client data;
 * the index is the weapon layer of the appearance, and null marks a native weapon not yet open (Tao Yaoyao's
 * lantern). Humanoid non-player character models have no weapon layer and are not registered.
 */
export const MHXY_WEAPON_SLOTS = mhxyPartnerWeapons.slots as Readonly<Record<string, readonly (WeaponKind | null)[]>>;

const mhxyCharacterWeapons = Object.fromEntries(MHXY_PARTNERS
  .filter((entry) => MHXY_WEAPON_SLOTS[entry.modelId] !== undefined)
  .map((entry) => [mhxyPartnerId(entry), [...new Set(MHXY_WEAPON_SLOTS[entry.modelId]!.filter((kind) => kind !== null))]]));

export function weaponActorId(id: string): string {
  return Object.hasOwn(authoredWeaponActors, id) ? authoredWeaponActors[id as keyof typeof authoredWeaponActors] : id;
}

export const CHARACTER_WEAPONS: Readonly<Record<string, readonly WeaponKind[]>> = {
  ...nativeCharacterWeapons,
  ...mhxyCharacterWeapons,
  ...Object.fromEntries(Object.entries(authoredWeaponActors).map(([id, actor]) => [id, nativeCharacterWeapons[actor]])),
} satisfies Partial<Record<CharacterId, readonly WeaponKind[]>>;

/** Heroes not registered here, such as the sanjie generals, cannot equip weapons. */
export function characterWeaponKinds(characterId: string): readonly WeaponKind[] {
  return CHARACTER_WEAPONS[characterId] ?? [];
}

export function weaponKindFromId(equipmentId: string): WeaponKind | undefined {
  return WEAPON_KINDS.find((kind) => equipmentId.startsWith(`weapon_${kind}_`));
}
