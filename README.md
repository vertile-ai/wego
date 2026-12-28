# WEGO Engine

A server engine for turn-based multiplayer games, written in TypeScript on Node.js, WebSocket and Postgres. It is the engine behind WEGO, a turn-based online game by Vertile AI.

The engine owns the parts every such game needs and no game wants to write twice: accounts and sessions, the request protocol, nearby-player sync, chat, the battle lifecycle, replays and persistence. Your game supplies the rules and the content through two interfaces.

It also contains WEGO's complete game rules: round resolution, damage and status effects, sects and their skills, star talents, summons, nascent spirits, equipment, monsters and dungeons, and the AI that plays them. See [Game rules](#game-rules). WEGO itself runs on this copy. Its story, art, sound, maps and player data are not part of this repository. A small sample game, `examples/duel`, shows the whole server API in about 600 lines.

## What the engine does

**Battle lifecycle: order, commit, resolve, replay.** Both sides submit orders for a round. The server locks them, asks your ruleset to resolve the round into an ordered list of events, and waits for each side to acknowledge the presentation before the next round opens. A side that misses the planning deadline gets the auto-orders your ruleset provides. Other players can spectate. Finished battles are recorded as replays and written to battle history.

**Deterministic randomness.** `createBattleRandom(seed)` derives every roll from the battle seed and the context of the roll (round, action, source, target, check). The same seed and the same orders give the same events, which is what makes replays and seeded tests possible.

**Accounts and sessions.** Register, log in, create and enter roles. A second login to the same account ends the first session. Each connection has a first-in, first-out request queue, and each account is handled one request at a time.

**Three ways in.** Human players use a WebSocket at `/ws`; the engine hands each request to your game's `dispatch`. AI-controlled accounts use authenticated HTTP under `/api/ai/`; the engine authenticates the request and hands it to your game's `aiRequest`. Inside `aiRequest` you can also serve the Model Context Protocol with the engine's `resolveMcpRequest`. The sample routes all three into one internal function, so there is a single copy of the game logic.

**Area of interest.** Players only receive movement and presence updates for players near them. Crowded areas are sent in batches, compressed above a size threshold.

**Grid world.** Walkability, portals, route validation, line of sight, standable cells and a route planner over a plain grid value, plus a registry for cells blocked at runtime. `world/movement` answers where a walk timed by the server clock stands, decides where a walk or flight starts, and finds a landing cell. A client's claimed start is taken only within legal speed plus a jitter tolerance the game chooses; the lead each accepted claim gains is carried into the next check, so many small forward claims cannot add up to a speed or teleport hack.

**Roaming NPCs.** `server/roaming-npcs` lets an NPC walk a closed path and stop for everyone while any player is talking to it. The server sends only when the NPC stops and walks on; clients work out the position from the path and the server clock, so every player sees it in the same place. After the last chat ends, or reaches the time limit the game sets, the NPC goes on from where it stood at its normal speed. The path, the speed and the limit belong to the game.

**Persistence.** A Postgres pool with a schema you extend, and a section writer that saves only the parts of a player's state that changed.

**Agent mode.** For tests and AI training the server can run with seeded randomness and a clock that only moves when told to through `POST /api/agent/clock/advance`. It is switched on from code, by passing `agent: { seed }` to `selectRuntime` (in the sample, to `startDuelServer`). `npm run example` runs in real mode.

## Quick start

You need Node.js 24 and Docker.

```bash
npm install
```

```bash
docker compose up -d --wait postgres
```

```bash
npm run example
```

The sample server listens on `http://127.0.0.1:4310`. Check it with:

```bash
curl http://127.0.0.1:4310/api/health
```

`PORT` changes the port. `DATABASE_URL` changes the database; the default is `postgres://engine:engine@127.0.0.1:55494/engine`, which is what `docker-compose.yml` starts.

## Tests

```bash
npm test
```

The tests boot the sample server in-process on a free port and drive it through the real WebSocket and HTTP protocol. A few assertions also read the test database directly, to check what was saved. Each test server gets its own `engine_test_*` database, created from `DATABASE_URL` and dropped afterwards. They cover accounts and session replacement, state surviving a restart, movement and nearby-player pushes, chat and rate limits, a battle played to the end, determinism for a fixed seed, order timeouts, PvP with a spectator, replays, the AI HTTP API and the Model Context Protocol.

```bash
npm run build
```

runs the type check. `npm run test:rust` runs the same tests on the optional [Rust engine](#rust-engine-optional). The parity and protocol tests of the native modules run under both commands once the addon is built, and are skipped otherwise.

## Using the engine in your game

The package exports TypeScript source. Use Node.js 24 with `tsx` and TypeScript's `bundler` module resolution. Set `ENGINE_COMMIT` to the full SHA of the revision you want to use. With npm 12, add `allow-remote=root` to your project's `.npmrc` to allow direct URL dependencies.

```bash
npm install --save-exact "wego-engine@https://codeload.github.com/vertile-ai/wego/tar.gz/${ENGINE_COMMIT}"
npm install --save-dev tsx typescript @types/node @types/pg @types/ws
```

Commit the lockfile and run your entry point with `tsx`. Import modules by their package paths, for example:

```ts
import { attachGameHost } from "wego-engine/server/game-host";
import { createBattleRandom } from "wego-engine/battle/battle-random";
import { PlayerError } from "wego-engine/player-error";
```

## Writing a game

A game implements two interfaces.

**`GameRuntime`** (`server/game-host.ts`) plugs your game into the server shell: how to load and save a player, the rules for roles, what a player's presence looks like to others, the welcome message, `dispatch`, which handles every WebSocket request, and `aiRequest`, which handles every authenticated AI HTTP request.

**`BattleRuleset`** (`server/battle-kernel.ts`) plugs your combat rules into the battle lifecycle: validating orders, auto-orders on timeout, resolving a round into events, settling the result, the view each side and each spectator gets, and what goes into a replay.

The server is assembled from a few calls. This is an abridged version of `examples/duel/server.ts`:

```ts
const agent = selectRuntime(options.agent);
const database = await openDatabase(url, { max: 5, schema: SCHEMA });
const server = createServer();
const { handleAiRequest } = attachGameHost(server, database, (host) => createDuelGame(host).runtime);
serveHttp(server, { service: "duel-example", agent, handleAiRequest });
await listen(server, port);
```

`openDatabase` creates the engine's `logins` and `accounts` tables and then runs your schema. If you use battle history or replays, add the engine's `BATTLE_HISTORY_SCHEMA`, `REPLAY_TABLE_SCHEMA` and `REPLAY_ACCESS_SCHEMA` fragments to it, as `examples/duel/server.ts` does.

Start from `examples/duel`:

| File | What it shows |
| --- | --- |
| `server.ts` | Wiring the database, host, HTTP routes and shutdown |
| `game.ts` | `GameRuntime`: player state, walking, chat, dispatch, AI tools |
| `battle.ts` | `BattleRuleset`: a two-unit-per-side ruleset with attack and defend |
| `map.ts` | A hand-written grid map |

### Starting a battle

Call `kernel.createSession` with the opening state, game fields and timing. The kernel assigns the battle ID and PvP tokens, records entry events, registers the session, starts the timer and writes the initial history. In PvE it calls `planServerOrders` for the first round and subsequent rounds. In a hosted PvP battle the clock waits for the other account to join. See `start` and `join` in [the duel example](examples/duel/battle.ts).

The `persistHistory` callback receives the latest views and only the commands accepted or resolved since the previous publication. Upsert these by battle, round and side. A presentation acknowledgement can have an empty command list. The supplied Postgres repository handles this automatically.

### Recording and checking a replay

When a new unit takes over an existing ID, return that ID from `ruleset.replay.substitutions(events)`. The recorder puts the replacement's full definition in `round.added`. Keep the old unit at the start of the round and apply the new definition at the replacement event. External producers can call `buildReplayRound` with a set of IDs initialized from the opening units.

Playback uses the recorded events. To check whether today's rules still reproduce a match, use [verifyReplay](battle/verify-replay.ts) with a fresh simulation. Record `openingHash` before the first order and `hash` after each round, using the same JSON fields in the same order for both runs.

```ts
const check = verifyReplay(recording, {
  stateHash: () => replayHash(game.view("ours"), game.view("enemy")),
  apply: round => game.resolve(round.orders),
});
```

The first mismatch returns `{ ok: false, round, expected, actual }`. Round zero means the opening changed. If the rules reject an order, the result includes the round and error. The duel example accepts `{ type: "replay", replayId, verify: true }` and checks the stored events and health against a fresh run.

### Broadcasting a match

To let signed-in viewers follow all PvP matches in the example, set `DUEL_BROADCAST_DIR` to a dedicated directory when starting the server. Leave it unset to keep broadcasts off. Send `broadcasts` to list matches, then `broadcast` with `replayId` and optionally `afterRound`, the number of settled rounds already received. A live match with no new rounds returns `{ waiting: true }`. Otherwise, decode `body` from base64, decompress it with gzip and parse the full JSON replay. The final result remains available after the match.

For a separate producer and server, use [createReplayFeed(directory)](server/replay-feed.ts) in both processes. Publish the opening, each settled prefix and the finish. The feed omits pending orders, the battle seed and side account IDs. The game decides which matches to publish and must supply spectator-safe units, events, resolved orders, results and presentation fields. Keep private match files outside this directory.

Use `formatBroadcast(source)` from `wego-engine/server/replay-feed` to get the same `{ replay, summary }` in memory without writing files.

## Rust engine (optional)

The hot paths have a native implementation in Rust, bound through N-API. The TypeScript engine stays complete and is the default; the native one is chosen when the process starts, with the Node export condition `wego-rust`. Both variants export the same names and types, so a game needs no source changes.

What is native:

| Module | Native part |
| --- | --- |
| `server/transport` | After the handshake, which is checked in JavaScript as `ws` checks it, the TCP connection moves to one Rust I/O thread: reads, frame decoding, unmasking, UTF-8 checks, the 64 KiB limit, ping/pong, the close handshake, framing and writes. JavaScript sees a small `ws`-compatible connection object (`readyState`, `send`, `close`, `terminate`, `message` and `close` events). |
| `server/area-of-interest` | The sector table and route batching. Hooks still run in JavaScript and the flush timer is still `serverSchedule`. Every message to a socket goes through one ordered queue, so it arrives in the order the TypeScript engine would send it; gzip, base64 and framing of route batches run on the I/O thread. |
| `world/grid`, `world/plan-route` | Connected regions (`isReachable`), the main area (`isStandable`, `nearestStandableCell`), the default `hasLineOfSight`, and the breadth-first search of `planRoute`. Routes are identical. |

Build the addon (needs a Rust toolchain; set `CARGO_TARGET_DIR` to build elsewhere) and enable it:

```bash
npm run build:rust                                  # writes native/wego_engine.node
node --conditions=wego-rust --import tsx server.ts  # or NODE_OPTIONS=--conditions=wego-rust
npm run test:rust                                   # the test suite on the native engine
```

With the condition set and no built addon, importing the engine fails with a message saying to run `npm run build:rust`; it never falls back to TypeScript silently. Files that import an overridden module must use its package path (`wego-engine/server/area-of-interest`, not a relative path) for the condition to apply.

Limits of the native engine:

- macOS and Linux only, plain TCP only (no TLS on the Node server; terminate TLS in a proxy).
- When incoming messages keep the JavaScript thread busy for more than 5 ms in one event-loop turn, the rest are delivered one per turn, connections taking turns, so timers, database replies and other players are not held up. A connection with 32 undelivered messages is not read until JavaScript catches up.
- Battle randomness stays in TypeScript: one roll costs less than a call into Rust.
- Cells passed to the native grid functions must be integers.
- The native hub reads `entry.connection` when an entry is passed to it, and caches each entry's `playerLeft` message, so an entry's account id must not change. Hooks must not call back into the hub.
- `entry.transport` is undefined and the hub keeps the missed-batch marker on the I/O thread instead of in `entry.missedRouteBatch`.
- `server.close()` does not wait for WebSocket connections, because they no longer belong to the HTTP server; close them first (the host's `closeConnections` does).
- gzipped route batches decode to the same rows, but the compressed bytes can differ from Node's zlib.

## Tournaments

Import `tournament` from `wego-engine/rules/tournament`. Pass the rules and a map of series scores keyed by fixture ID. Each score has `a`, `b` and `score: [winsA, winsB]` in draw order. Play the unfinished pairings in `next.matches` that have two entrants, then pass the updated scores back. Only completed series count. The [runnable example](examples/tournament.ts) uses eleven entrants and five first-round byes. Run it with `npx tsx examples/tournament.ts`.

| Format | How it works |
| --- | --- |
| `single` | One series loss eliminates the entrant. The highest seeds receive byes. |
| `double` | A loss in the upper bracket sends the entrant to the lower bracket. A win by the lower finalist in the grand final triggers a deciding series. |
| `round-robin` | Each pair plays once. The top row wins after all series finish. |
| `groups` | Deal entrants into balanced pools of at most `groupSize` (default 4). The top `advancePerGroup` (default 2) in each enter the knockout. |
| `auto` | Go directly to the knockout up to and including `directKnockoutThreshold` (default 16). Above it, use groups. |

These defaults are project choices. For groups and automatic draws, `knockout` can be `single` (default) or `double`. Use a single group as large as the field for a round-robin qualifier. Standings sort by points (default 3 for a win and 1 for a loss), game differential and draw order. Set `winPoints` and `lossPoints` to change the awards. Pass players in seed order or supply a draw `seed` to shuffle them deterministically.

Set `bestOf` to any positive odd integer, including 1. Optional `roundBestOf` keys are `points`, the upper or single bracket size (4, 8, 16 and so on), `upperFinal`, `lower` and `final`. The last setting applies to both grand final series. For example, `bestOf: 1, roundBestOf: { 4: 3, final: 5 }` changes only the semifinals and final of a single-elimination event.

## Game rules

`rules/` holds the rules as plain functions over plain data. They need no server or database. Battles and rolls take their random source as an argument, so a result can be reproduced from its seed.

This plays a five-on-five battle to its end, with the built-in AI on both sides:

```ts
import { createBattleRandom } from "wego-engine/battle/battle-random";
import { planPlayerDecisions } from "wego-engine/rules/player-ai";
import { determineBattleOutcome, resolveRound } from "wego-engine/rules/resolve-round";
import { createFiveVFiveScenario } from "wego-engine/rules/scenario";

let state = createFiveVFiveScenario("balanced", "pve").initialState;
while (!determineBattleOutcome(state)) {
  const orders = [...planPlayerDecisions(state, "ours"), ...planPlayerDecisions(state, "enemy")].map(({ order }) => order);
  const result = resolveRound(state, orders, { random: createBattleRandom(`my-seed:${state.round}`) });
  console.log(state.round, result.events.length, "events");
  state = result.nextState;
}
console.log(determineBattleOutcome(state));
```

And this computes the stat panel of a summon:

```ts
import { calculateSummonPanel, summonAttributesAtLevel } from "wego-engine/rules/summon-rules";

const panel = calculateSummonPanel({
  level: 104,
  growth: 1.245,
  aptitudes: { attack: 1200, defense: 1200, health: 1400, magic: 1500, speed: 1380 },
  attributePoints: summonAttributesAtLevel(104, { strength: 0, constitution: 0, endurance: 0, agility: 0, magic: 570 }),
});
// { hp: 1929, mp: 2556, attack: 647, defense: 476, spirit: 770, speed: 282, ... }
```

### Where to find a rule

`rules/index` re-exports the most used functions and types. Import anything else from its own module.

| Topic | Modules in `rules/` |
| --- | --- |
| Resolving a round: action order, triggers, round end, outcome | `resolve-round`, `round/*`, `order-validation`, `battle`, `unit`, `types` |
| Damage, hit, dodge, critical hits, seals, cultivation in battle | `rules`, `round/damage`, `round/healing`, `round/status`, `status-classes` |
| A battle around the resolver: parsing submitted orders, calling summons and nascent spirits mid-battle, moving a lineup to the other side, next-stage opponents, story battle outcomes, the authoritative ending, settlement facts | `battle-orders`, `battle-reserves`, `battle-sides`, `encounter-battle`, `battle-outcome`, `battle-settlement` |
| What each side may see of a battle: the filtered view, effective skill costs, the spectator view, status polarity | `battle-view` |
| A boss whose HP is one pool shared by many battles: syncing each round, and the daily pool itself (HP that grows with each new account, scores, deaths and revive waits, the day's ranking) | `world-boss-battle`, `shared-boss-pool` |
| Formations, counters, time of day, team modifiers | `formations`, `formation-skills`, `time`, `team-modifiers` |
| Hero panels: attribute points, equipment, sect passives | `build`, `sect-passives`, `fortune`, `level-curve`, `hero-panel` |
| Equipment: crafting, gems, affixes, passives, sets, rage skills | `equipment-*`, `forge`, `sets`, `guaxiang`, `character-runes`, `rage-abilities`, `native-*-set-skills` |
| Sects, skill trees, soul formulas, star talents | `sects`, `sect-skill-tree`, `soul-formulas`, `star-talents`, `star-talent-*`, `star-burst` |
| Character skills and traits | `character-skills`, `native-character-traits`, `leader-traits` |
| Summons: growth, panel, washing, breeding, skills, gear, rating | `summon-*`, `summons`, `dragon-tripod`, `soul-skills`, `divine-beasts`, `special-summons` |
| Summons: species data, the final battle panel with skills, runes and gear, and every training step | `summon-species`, `summon-panel`, `summon-actions` |
| Nascent spirits | `nascent-spirit*` |
| Progression of treasures, the dragon tripod and equipment sets | `treasure-progression`, `dragon-tripod-progression`, `equipment-set-progression` |
| Items, medicine, treasures, transformation cards | `inventory`, `round/consumables`, `treasures`, `transformation-cards` |
| Progress outside battle: experience, level and realm, cultivation, life skills, stamina and vitality pools | `world/experience-curve`, `world/realm`, `world/cultivation`, `world/life-skills`, `world/support-skills` |
| Wild encounters, monsters, dungeons, bosses | `npc-units`, `monster-*`, `wild-encounters`, `world/wild-encounters`, `tower`, `panlong`, `zhenmo`, `hero-dungeon`, `world-boss`, `star-boss-scripts` |
| Monsters on shared field maps that every player can challenge: spawn cells, claiming one for a battle and settling it, drops over level bands, the unique top-star monster, the escorting squad, drop timers on the server clock | `world/field-monsters` (timers in `server/field-schedule`) |
| Hidden wild encounters step by step: the checks on a new cell, setting up the battle, the capture roll; the cost of a defeat and the reward of a won encounter | `world/wild-encounter-roll`, `world/battle-aftermath` |
| Rules explained in Chinese text, for AI players that only see what an interface returns: what each unit can and cannot do now, status, medicine and skill effects with real numbers, a glossary | `battle-guide` (`battleGuide(view)` for a whole battle view), `skill-guide`, `combat-terms` |
| AI: players, monsters, evaluating a skill | `player-ai` (whole-team orders), `monster-ai`, `tactical-ai` (scoring under `player-ai`), `ai-core`, `ability-insight`, `round-sim` |
| Economy: a market whose prices move with trades, buying and selling | `economy/trade-market`, `economy/trade` |
| Rewards: tiered prize pools, weighted and choice draws, drop checks, a stop-timing lottery, points and exchanges | `economy/reward-pools`, `economy/draws`, `economy/first-clear`, `economy/lottery`, `economy/points` |
| PvP scoring; a ranked ladder: hidden rating, divisions, promotion series, season reset, queue pairing | `pvp-scoring`, `ladder` |
| Ready-made line-ups and a five-on-five test battle | `compositions`, `scenario`, `test-harness` |
| Optional second summon set | `mhxy-*` |

PvE monster data (squads, dungeon floors, bosses and their scripts, band curves, wild species) lives in `config/units/*.yaml` and is read when the module that uses them is imported. Each YAML file has a zod schema next to it (`<name>.schema.ts`) that describes every field and rejects unknown fields and out-of-range values; references to abilities, summon skills, sect paths and boss scripts are checked in `config/units/references.ts`. Run `npm run check:config` after editing a file: it prints every problem with its file and path and exits 1 if there is any.

Each system is its own module, so a game can use the ones it wants. The battle rules do not depend on the economy or reward modules.

These things are left to the game:

- **Prizes, goods and planning.** The economy and reward modules hold the mechanisms and the probability algorithms. The game passes in its goods and base prices, its prizes with their values, weights and chances, and decides which activity gives what and when. `tests/economy.test.ts` shows both with sample data.
- **Monster looks.** Units carry a model ID and nothing else. Call `setMonsterAppearance` from `rules/npc-units` once at startup to add dyes, weapons or adornments of your own.
- **Treasure map targets.** `addInventoryItem` takes a function that picks the target cell, because maps are not part of the engine. It throws if a treasure map is added without one.

### Where the numbers come from

These rules come from WEGO. They are not a verified copy of any other game. They were worked out by watching the reference games, measuring results, reading public material and client data, and filling the gaps. Comments next to the values say which it was:

| Wording in the comments | Meaning |
| --- | --- |
| observed | Measured or seen in a reference game |
| reference client data | Read from the reference game's client tables; numbers such as 01343 are table IDs |
| public material | Official announcements, guides or bestiaries |
| derived | Calculated from other known values |
| WEGO setting | Chosen for WEGO |
| unconfirmed | A best guess that nobody has checked against the reference game |

A value without such a note has no recorded origin. Treat it as unconfirmed. Summon growth tiers from band 65 up were observed or taken from public material. The full table is unconfirmed and the tiers below band 65 are placeholders.

Summon HP, attack, defense, spirit and speed use [historical desktop estimates](https://sw.17173.com/content/2017-01-26/20170126184503241.shtml) checked against [worked examples](https://www.cnblogs.com/dewxin/p/19466102). The HP spreadsheet uses 0.01008 for the level-squared term. All five aptitudes enter linearly. Speed depends on the entire attribute allocation, with agility weighted seven times as much as each other attribute. The current reference server's exact formulas and rounding are unconfirmed. MP, physical hit and dodge, and washing and breeding odds are WEGO settings.

Character revival HP is derived from battle observations. The necklace follows 4 × character level + 100 across levels 99, 109, 119, 129 and 150. The feather follows 5 × character level at 99, 119 and 129. Only the level-119 feather samples have an explicit skill identifier. The other two tiers use timing and HP changes. Casting the birth blessing and triggering it use separate curves based on the caster's skill level. See [skill-level.ts](rules/skill-level.ts) for the measured points and assumptions.

Healing caps use the recipient's level. Reference descriptions 01343 and 01344 list 25% of maximum HP up to 15 times level for Tianjiang Ganlin and 15% up to 12 times level for Qunti Jingxin. The latter is consistent with the [balance update](https://htz.duoyi.com/diy/newcont/tianyan/) and observed caps of 1188, 1428 and 1548 at levels 99, 119 and 129. The revival descriptions for Huanhun Jue and Huisheng Zhi Shu specify 10 and 18 times level respectively. WEGO applies the limit to both restored HP and the restored HP ceiling after bonuses. This interpretation has not been verified on a capped revival in the reference game.

Blood sacrifice is a provisional estimate. Adding 15% of the target's maximum HP to the factor-6 curve reproduces one measured target and falls 70 HP short for another in the same cast. The available observations do not separate all modifiers. Deception has only one confirmed level bracket. The Lingyue curves are also estimates. None of these fits establishes the reference server's exact formula.

Skill, item and unit names and their descriptions are in Chinese. Comments use the code's identifiers, or pinyin where no identifier exists.

`WEGO_MHXY_SUMMON_SKILLS=1`, read when the process starts, switches on an optional second set of summons and summon skills.

## Layout

| Path | Contents |
| --- | --- |
| `server/` | Host, HTTP, accounts, database, section writer, area of interest, chat, battle kernel, replays, battle history, Model Context Protocol adapter, field monster drop timers, roaming NPCs |
| `battle/` | Seeded randomness, roll helpers, probability helpers, event collector, session phase helpers |
| `rules/` | WEGO's game rules and their data tables |
| `config/units/` | PvE monster data as YAML, one zod schema per file, `npm run check:config` |
| `world/` | Grid functions, route planner, walks timed by the server clock, dynamic blocks, the chat message type |
| `runtime.ts` | Clock, randomness, ids and timers, in real and agent mode |
| `player-error.ts` | The error type whose message is shown to the player |
| `native/`, `rust/` | The optional Rust engine and its TypeScript bindings |
| `examples/duel/` | The sample game |
| `tests/` | End-to-end tests against the sample, and checks of the game rules |

## Limitations

These are true of version 0.1.0 and are stated so you can decide before you build on it.

- **Most error messages are in Chinese.** Messages the engine sends to players (login, rate limits, waiting for an opponent and so on) are Chinese strings and are not yet configurable. A few connection-level messages are English.
- **Battles have two sides.** The sides are `ours` and `enemy`, and the modes are `pve` and `pvp`.
- **Active battles live in memory.** A battle that is in progress when the server restarts is gone. Finished battles, replays and player state are in the database.
- **Battle state needs a `units` map.** The kernel records every resolved round for replays, so battle state must contain `units: Record<string, { id }>` even if your game never serves replays. The replay table also needs one label column of your choice.
- **PvE access checks are yours.** In a PvE battle the kernel does not check who is asking for the view. Your game must check that the account belongs to the battle, as the sample does.
- **The wire protocol is fixed.** Message types such as `sessionEnded`, `roles`, `error`, `playerMoved`, `playerLeft` and `playerRoutes`, the close codes 4001 (session replaced) and 1011 (save failed), the `/ws` path and the routes under `/api/ai/` are part of the engine.
- **Account rules are fixed.** Account types are `human` and `ai`. Username and password rules live in `server/auth.ts`.
- **Some policy values are constants.** Replays are kept 90 days and a player can favourite 50. A finished replay waits 30 minutes in memory to be picked up. Battle history is kept 10 days, and finished sessions stay in memory that long. A message can be at most 64 KiB, the chat store retains 200 messages, and crowd batching sizes and intervals are fixed.
- **AI sessions live in memory.** Bearer tokens for AI accounts do not expire and are lost on restart.
- **No login rate limit.** Put one in front of the server if it faces the internet.
- **One server per process.** The runtime selected by `selectRuntime` is process-wide.
- **`listen()` binds to 127.0.0.1.** Put a reverse proxy in front for anything else.
- **Bigints are parsed as numbers.** Importing `server/database.ts` registers a parser for Postgres `int8` for the whole process.
- **In agent mode pass the server clock to replay queries.** `listReplays`, `getReplay` and `updateReplayFlags` default to the wall clock.
- **Not on npm.** Use it from source for now.

## Licence

MIT. See [LICENSE](LICENSE).

The licence covers the code and data in this repository as Vertile AI's work. Names of games, characters, skills and items that belong to other companies remain theirs. This project is not affiliated with or endorsed by them.
