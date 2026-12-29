# WEGO 引擎

[English](README.en.md)

回合制网游引擎，规则逆向自《梦幻西游》和《幻唐志》。

可用于开发回合制网游、计算面板、模拟对战和测试阵容。

## 内容

- 战斗：出手顺序、命中、暴击、封印、伤害、修炼、阵法
- 养成：资质、成长、加点、炼妖、洗宠、宝石、打造、门派、元神
- 怪物：野怪、副本、首领
- 经济：商会、奖池、积分兑换
- 竞技：天梯、赛事
- 战斗 AI
- 联机服务端

规则依据游玩经验、对局录像和客户端数据。无法逆向的数值为自定，见代码注释。

## 使用

启动示例游戏：

```bash
npm install
docker compose up -d --wait postgres
npm run example
```

不启动服务器，直接计算召唤兽面板：

```ts
import { calculateSummonPanel, summonAttributesAtLevel } from "wego-engine/rules/summon-rules";

calculateSummonPanel({
  level: 104,
  growth: 1.245,
  aptitudes: { attack: 1200, defense: 1200, health: 1400, magic: 1500, speed: 1380 },
  attributePoints: summonAttributesAtLevel(104, { strength: 0, constitution: 0, endurance: 0, agility: 0, magic: 570 }),
});
// { hp: 1929, mp: 2556, attack: 647, defense: 476, spirit: 770, speed: 282, ... }
```

更多用法和限制见[参考文档（英文）](docs/reference.en.md)。

## 技术栈

- TypeScript、Node.js 24
- WebSocket
- Postgres
- Rust（可选）

## 许可

[MIT](LICENSE)。与《梦幻西游》《幻唐志》官方无关。
