import { abilities } from "./abilities";
import { DRAGON_SOUL_SKILLS } from "./dragon-tripod";
import { formations, formationSkillText } from "./formations";
import { sets } from "./sets";
import { soulSkillId } from "./soul-skills";
import { starTalentDefinitionByNativeTalentId } from "./star-talents";
import { SUMMON_SKILL_CATALOG } from "./summon-skill-catalog";
import { treasures, treasureDescription } from "./treasures";

let sources: Map<string, { label: string; description?: string }> | undefined;
/** Name and text of the skill, set, treasure or star talent behind a `sourceSkillId`. */
export function skillSource(id: string): { label: string; description?: string } | undefined {
  const star = id.match(/^star-talent\.(\d+)$/);
  if (star) {
    const node = starTalentDefinitionByNativeTalentId(Number(star[1]));
    return node && { label: node.name, description: node.displayDescription || node.description };
  }
  sources ??= new Map([
    ...treasures.flatMap(t => t.kind === "passive" && t.skill ? [["treasure_" + t.skill, { label: t.name, description: treasureDescription(t, 1) }] as const] : []),
    ...formations.flatMap(f => f.skill ? [["formation_skill_" + f.skill.id, { label: f.skill.name, description: formationSkillText(f, 1) }] as const] : []),
    ...DRAGON_SOUL_SKILLS.map(s => [soulSkillId(s.id), { label: s.name, description: s.description }] as const),
    ...Object.values(SUMMON_SKILL_CATALOG).map(s => [s.id, { label: s.label, description: s.description }] as const),
    ...Object.entries(abilities).map(([key, a]) => [key, { label: a.label, description: a.description }] as const),
    ...Object.values(sets).map(s => ["set_" + s.id, { label: s.referenceName, description: s.description }] as const),
  ]);
  return sources.get(id);
}
