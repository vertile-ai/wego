# WEGO Engine

[中文](README.md)

An engine for turn-based online games, with rules reverse engineered from Fantasy Westward Journey (梦幻西游) and Huan Tang Zhi (幻唐志).

Use it to build turn-based online games, calculate stats, simulate battles and test line-ups.

## Contents

- Battle: action order, hit, critical hits, seals, damage, cultivation, formations
- Progression: aptitudes, growth, attribute points, breeding, washing, gems, crafting, sects, nascent spirits
- Monsters: wild monsters, dungeons, bosses
- Economy: trading center, prize pools, points exchange
- Competition: ladder, tournaments
- Battle AI
- Multiplayer server

The rules are based on play experience, match recordings and client data. Values that could not be reverse engineered are custom. See the code comments.

## Usage

Start the sample game:

```bash
npm install
docker compose up -d --wait postgres
npm run example
```

Calculate a summon's stats directly, without starting a server:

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

See the [reference](docs/reference.en.md) for more usage and limitations.

## Tech stack

- TypeScript, Node.js 24
- WebSocket
- Postgres
- Rust (optional)

## Licence

[MIT](LICENSE). Not affiliated with Fantasy Westward Journey or Huan Tang Zhi.
