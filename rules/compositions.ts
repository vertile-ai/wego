import { getSectPath, UNAFFILIATED_PATH, type SectId, type SectPathDefinition } from "./sects";

export type CompositionId = "balanced" | "physical_pressure" | "spell_control" | "sustain";
export type CompositionSlot = "seal" | "support" | "physical-a" | "physical-b" | "magic";

export interface CompositionMember {
  slot: CompositionSlot;
  sectId: SectId | "";
  pathId: string;
}

export interface TeamComposition {
  id: CompositionId;
  name: string;
  nameEn: string;
  summary: string;
  summaryEn: string;
  members: CompositionMember[];
}

const compositionSpecs: TeamComposition[] = [
  {
    id: "balanced",
    name: "均衡五职",
    nameEn: "Balanced five",
    summary: "封控、辅助、双物理和法术面伤各占一个位置。",
    summaryEn: "One control, one support, two physical slots, and one caster.",
    members: [
      { slot: "seal", sectId: "qixing_fangcun", pathId: "talisman_guard" },
      { slot: "support", sectId: "wuliang", pathId: "recovery" },
      { slot: "physical-a", sectId: "tiance", pathId: "breakthrough" },
      { slot: "physical-b", sectId: "lingxiao_tiangong", pathId: "thunder_guard" },
      { slot: "magic", sectId: "donghai_longgong", pathId: "tidal_wave" },
    ],
  },
  {
    id: "physical_pressure",
    name: "双锋压阵",
    nameEn: "Physical pressure",
    summary: "双物理先手配合高速干扰，快速压低关键单位。",
    summaryEn: "Two physical carries pair with swift disruption to pressure key units.",
    members: [
      { slot: "seal", sectId: "tianmo_li", pathId: "swift_seal" },
      { slot: "support", sectId: "nanhai_putuo", pathId: "spring_rain" },
      { slot: "physical-a", sectId: "tiance", pathId: "hidden_edge" },
      { slot: "physical-b", sectId: "wanshou_ling", pathId: "rampage" },
      { slot: "magic", sectId: "mowang_shan", pathId: "eruption" },
    ],
  },
  {
    id: "spell_control",
    name: "星火封锁",
    nameEn: "Spell control",
    summary: "法术覆盖和持续封控叠加，争取安全的结算顺序。",
    summaryEn: "Layer spell coverage and control to shape a safe resolution order.",
    members: [
      { slot: "seal", sectId: "qixing_fangcun", pathId: "curse_script" },
      { slot: "support", sectId: "nanhai_putuo", pathId: "compassion" },
      { slot: "physical-a", sectId: "youming_difu", pathId: "dominion" },
      { slot: "physical-b", sectId: "pansi_ling", pathId: "silk_bind" },
      { slot: "magic", sectId: "mowang_shan", pathId: "red_flame" },
    ],
  },
  {
    id: "sustain",
    name: "续航反打",
    nameEn: "Sustain and counter",
    summary: "治疗、增益和多面输出换取更长的战斗窗口。",
    summaryEn: "Healing, buffs, and flexible output create a longer battle window.",
    members: [
      { slot: "seal", sectId: "zhenyuan_wuzhuang", pathId: "heavenly_seal" },
      { slot: "support", sectId: "wuliang", pathId: "benediction" },
      { slot: "physical-a", sectId: "wuming_gu", pathId: "soul_harvest" },
      { slot: "physical-b", sectId: "zhenyuan_wuzhuang", pathId: "sword_intent" },
      { slot: "magic", sectId: "donghai_longgong", pathId: "deep_current" },
    ],
  },
];

export const compositions: Record<CompositionId, TeamComposition> = Object.fromEntries(
  compositionSpecs.map((composition) => [composition.id, composition]),
) as Record<CompositionId, TeamComposition>;

export const compositionList = compositionSpecs;

export function getComposition(id: string | undefined): TeamComposition {
  return id && id in compositions ? compositions[id as CompositionId] : compositions.balanced;
}

export function getCompositionPath(member: CompositionMember): SectPathDefinition {
  if (member.sectId === "" && member.pathId === "") return UNAFFILIATED_PATH;
  const path = getSectPath(member.sectId, member.pathId);
  if (!path) {
    throw new Error(`未知流派 ${member.sectId}/${member.pathId}。`);
  }
  return path;
}
