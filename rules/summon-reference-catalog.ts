export type SummonReferenceCategory =
  | "special"
  | "rare-beast"
  | "divine-beast"
  | "level-range"
  | "ascended";

export interface SummonReferenceEntry {
  id: string;
  referenceName: string;
  category: SummonReferenceCategory;
  categoryLabel: string;
  sourceUrl: string;
}

type AuthoredSummonReference = readonly [referenceName: string, sourceSlug: string];

const OFFICIAL_CATALOG_ROOT = "https://htz.duoyi.com/topic/pet/m";

const groups: readonly {
  category: SummonReferenceCategory;
  categoryLabel: string;
  entries: readonly AuthoredSummonReference[];
}[] = [
  {
    category: "special",
    categoryLabel: "特殊宠物",
    entries: [
      ["熊小月", "xiongxiaoyue"], ["小朵", "xiaoduo"], ["鹿小淘", "luxiaotao"],
      ["熊小竹", "xiongxiaozhu"], ["重炮小熊", "zhongpaoxiaoxiong"], ["福德小神", "fudexiaoshen"],
      ["吉祥", "jixinag"], ["小葫芦", "xiaohulu"], ["小欣", "xiaoxin"], ["小贝", "xiaobei"],
      ["小武", "xiaowu"], ["嵩鼠", "songshu"], ["狐小萌", "huxiaomeng"], ["桃小仙", "taoxiaoxian"],
      ["菩提小祖", "puti"], ["青瓷姬", "qingciji"], ["战神罗成", "luochneg"], ["天蓬", "tianpeng"],
      ["碧波仙子", "biboxianzi"], ["玄武", "xuanwu"], ["虎女", "hunv"],
    ],
  },
  {
    category: "rare-beast",
    categoryLabel: "珍兽",
    entries: [
      ["珍兽云露", "yunlu"], ["珍兽洪荒", "honghuang"], ["珍兽沧月", "cangyue"],
      ["珍兽兔乖乖", "tuguaiguai"], ["珍兽小肥羊", "xiaofeiyang"], ["珍兽如意", "ruyi"],
      ["珍兽大胖熊", "dapangxiong"], ["珍兽祸斗", "huodou"],
    ],
  },
  {
    category: "divine-beast",
    categoryLabel: "神兽",
    entries: [
      ["神兽兔无双", "tuwushuang"], ["神兽玉龙将", "yulongjiang"], ["神兽青蛇", "shenshouqingshe"],
      ["神兽龙马", "shenshoulongma"], ["神兽虎翼德", "huyide"], ["神兽牛云长", "niuyunchang"],
      ["逍遥神牛", "shenniu"], ["神兽雪精灵", "xuejingling"], ["神兽大葫芦", "dahulu"],
      ["神兽玉兔", "yutu"], ["神兽小龙人", "xiaolongren"], ["神兽大熊猫", "daxiongmao"],
      ["神兽小马", "xiaoma"], ["神兽百灵羊", "bailingyang"], ["神兽孙小圣", "sunxiaosheng"],
      ["神兽雷吉斯", "leijisi"], ["神兽时光叽", "shiguangji"], ["神兽招财旺", "zhaocaiwang"],
      ["神兽冲天猪", "chongtianzhu"], ["神兽鼠剑仙", "shujianxian"],
    ],
  },
  {
    category: "level-range",
    categoryLabel: "0-25级参战",
    entries: [
      ["金钱龟", "jinqiangui"], ["大耳兔", "daertu"], ["大蝙蝠", "dabianfu"], ["野猪", "yezhu"],
      ["异蛇", "yishe"], ["飞贼", "feizei"], ["调皮鬼", "tiaopigui"], ["骷髅", "kulou"],
      ["强盗", "qiangdao"], ["花魂", "huahun"], ["霜狼", "shuanglang"], ["猴子", "houzi"],
      ["花蜘蛛", "huazhizhu"], ["蛮熊", "manxiong"], ["金鹰", "jinying"], ["猫女", "maonv"],
      ["山精", "shanjing"],
    ],
  },
  {
    category: "level-range",
    categoryLabel: "35-45级参战",
    entries: [
      ["蚌女", "bangnv"], ["蛇妖", "sheyao"], ["灵猿", "lingyuan"], ["鱼兵", "yubing"],
      ["龙须豹", "longxubao"], ["蟹将", "xiejiang"], ["狐精", "hujing"],
      ["龟丞相", "guichengxiang"], ["山绒", "shanrong"],
    ],
  },
  {
    category: "level-range",
    categoryLabel: "55-65级参战",
    entries: [
      ["财迷鬼", "caimigui"], ["僵尸", "jiangshi"], ["幽魂", "youhun"], ["妖鬼", "yaogui"],
      ["牛头", "niutou"], ["马面", "mamian"], ["无常", "wuchang"], ["飞翼仙子", "feiyi"],
      ["龙女", "longnv"], ["蝴蝶精灵", "hudie"], ["瑞兽", "ruishou"], ["天兵", "tianbing"],
      ["凤凰", "fenghuang"], ["蛟龙", "jiaolong"], ["灵石护卫", "lingshihuwei"], ["紫金炉", "zijinlu"],
    ],
  },
  {
    category: "level-range",
    categoryLabel: "75-85级参战",
    entries: [
      ["穿山甲", "chuanshanjia"], ["松果", "songguo"], ["海象", "haixiang"], ["大嘴鸟", "dazuiniao"],
      ["九色鹿", "jiuselu"], ["罗刹女", "luochanv"], ["金刚狼", "jinganglang"],
      ["九尾灵狐", "jiuweilinghu"], ["镇岳龙蜥", "zhenyuelongxi"],
      ["赤炎童子", "chiyantongzi"], ["火猪骑士", "huozhuqishi"],
    ],
  },
  {
    category: "level-range",
    categoryLabel: "95-105级参战",
    entries: [
      ["璃珠", "lizhu"], ["文龙", "wenlong"], ["建木仙", "jianmuxian"], ["飞羽", "feiyu"],
      ["蒲牢", "pulao"], ["死亡骑士", "siwangqishi"], ["芙蓉仙子", "furongxianzi"],
      ["千年白猿", "baiyuan"], ["烈焰战神", "lieyan"], ["雪舞", "xuewu"], ["弈灵", "yiling"],
      ["酒仙小熊猫", "xiaoxiongmao"], ["坐狮", "zuoshi"], ["幽灵虎", "youlinghu"],
      ["九头鸟", "jiutouniao"], ["浣熊大师", "huanxiong"], ["火凤灵", "huofengling"],
      ["巡海章鱼", "zhangyu"], ["瑶池天女", "yaochitiannv"], ["妙音", "miaoyin"], ["呆枭", "daixiao"],
    ],
  },
  {
    category: "level-range",
    categoryLabel: "115-125级参战",
    entries: [
      ["长琴", "changqin"], ["深渊海马", "haima"], ["龙虾骑士", "longxiaqishi"],
      ["桂花精灵", "guihua"], ["月影兔", "yueyingtu"], ["萼华仙子", "ehuaxianzi"],
      ["影卫", "yingwei"], ["怒鳞", "nulin"], ["水灵", "shuiling"], ["月光", "yueguang"],
      ["灵犀", "lingxi"], ["火羽", "huoyu"], ["桃花仙子", "taohuaxianzi"], ["狐灵", "huling"],
    ],
  },
  {
    category: "ascended",
    categoryLabel: "飞升宠物",
    entries: [
      ["典虎", "dianhu"], ["望归", "wanggui"], ["神石护卫", "shenshi"], ["镜花灵", "jinghualing"],
      ["暗月龙姬", "anyuelongji"], ["九幽魔将", "jiuyoumojiang"], ["雷神", "leishen"],
      ["鹿灵", "luling"], ["画魂", "hua_hun"], ["灵剑仙子", "lingjian"], ["剑魂", "jianhun"],
      ["翎羽", "lingyu"], ["贪狼", "tanlang"], ["灵墨", "lingmo"], ["偃师", "yanshi"],
      ["蚩尤武魂", "chiyou"], ["雨师", "yushi"], ["风伯", "fengbo"], ["轩辕剑灵", "jianling"],
      ["金角", "jinjiao"], ["银角", "yinjiao"], ["虎力", "huli"], ["鹿力", "luli"], ["羊力", "yangli"],
    ],
  },
] as const;

/** Reference catalog of summon names and groups; it only aligns names and groups and reuses no external values, art, or skill implementations. */
export const SUMMON_REFERENCE_CATALOG: readonly SummonReferenceEntry[] = groups.flatMap((group) =>
  group.entries.map(([referenceName, sourceSlug]) => ({
    id: `reference-${sourceSlug}`,
    referenceName,
    category: group.category,
    categoryLabel: group.categoryLabel,
    sourceUrl: `${OFFICIAL_CATALOG_ROOT}/${sourceSlug}.shtm`,
  })),
);

