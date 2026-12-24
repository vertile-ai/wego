/**
 * Player level and realm as plain transitions. A level costs the current experience the level needs; the realm caps the
 * level. Ascension drops the level, tribulation keeps it. The game keeps the record and announces the result.
 */

import { PlayerError } from "../../player-error";
import {
  ASCENSION_LEVEL,
  ASCENSION_LEVEL_DROP,
  PLAYER_REALM_LABELS,
  TRIBULATION_LEVEL,
  characterExperienceForNextLevel,
  levelCapForRealm,
  type PlayerRealm,
} from "./experience-curve";

export interface RealmProgress {
  level: number;
  /** Unspent player experience. */
  experience: number;
  realm: PlayerRealm;
}

/** Level and realm, the part of the record ascension and tribulation change. */
export type RealmStanding = Pick<RealmProgress, "level" | "realm">;

/** One level up, paid from the current experience; refused at the realm's cap or when the experience is short. */
export function levelUp(progress: RealmProgress): RealmProgress {
  const { level, experience, realm } = progress;
  const cap = levelCapForRealm(realm);
  if (level >= cap) {
    throw new PlayerError(realm === "mortal" ? `未飞升最高 ${cap} 级，${ASCENSION_LEVEL} 级起可以飞升。`
      : realm === "ascended" ? `飞升后最高 ${cap} 级，需要渡劫才能继续升级。` : `已达满级 ${cap} 级。`);
  }
  const required = characterExperienceForNextLevel(level);
  if (experience < required) throw new PlayerError(`经验不足：升到 ${level + 1} 级需要 ${required}，当前 ${experience}。`);
  return { level: level + 1, experience: experience - required, realm };
}

/**
 * Ascension: a mortal at the ascension level becomes ascended and drops `ASCENSION_LEVEL_DROP` levels. The game's own
 * conditions run in `requirement`, after the realm and level checks.
 */
export function ascend(progress: RealmStanding, requirement?: () => void): RealmStanding {
  const { level, realm } = progress;
  if (realm !== "mortal") throw new PlayerError(`当前境界为${PLAYER_REALM_LABELS[realm]}，不能再飞升。`);
  if (level < ASCENSION_LEVEL) throw new PlayerError(`人物达到 ${ASCENSION_LEVEL} 级才能飞升，当前 ${level} 级。`);
  requirement?.();
  return { level: level - ASCENSION_LEVEL_DROP, realm: "ascended" };
}

/** Tribulation: an ascended player at the tribulation level passes it and keeps the level. `requirement` as in `ascend`. */
export function tribulate(progress: RealmStanding, requirement?: () => void): RealmStanding {
  const { level, realm } = progress;
  if (realm !== "ascended") throw new PlayerError(realm === "mortal" ? "需要先飞升才能渡劫。" : "已经渡劫。");
  if (level < TRIBULATION_LEVEL) throw new PlayerError(`人物达到 ${TRIBULATION_LEVEL} 级才能渡劫，当前 ${level} 级。`);
  requirement?.();
  return { level, realm: "tribulated" };
}
