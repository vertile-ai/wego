import { CUSTOM_CHARACTERS, getCharacterIdentity } from "./character-skills";
import type { CharacterRace } from "./native-player-characters";
import type { SectId } from "./sects";
import type { CharacterId } from "./types";

const SECT_RACE: Record<SectId, CharacterRace | "all"> = {
  tiance: "human",
  wuliang: "human",
  qixing_fangcun: "human",
  tianmo_li: "human",
  guigu: "human",
  lingxiao_tiangong: "immortal",
  nanhai_putuo: "immortal",
  donghai_longgong: "immortal",
  zhenyuan_wuzhuang: "immortal",
  wanshou_ling: "demon",
  mowang_shan: "demon",
  youming_difu: "demon",
  pansi_ling: "demon",
  lingyue: "demon",
  wuming_gu: "all",
};

export function canJoinSect(characterId: CharacterId | undefined, sectId: string): boolean {
  if (!characterId || !Object.hasOwn(SECT_RACE, sectId)) return false;
  const required = SECT_RACE[sectId as SectId];
  const { race } = getCharacterIdentity(characterId);
  return required === "all" || race === required || CUSTOM_CHARACTERS.some(character => character.id === characterId);
}
