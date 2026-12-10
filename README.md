# Iron Summit

A robot-combat league simulator. Six national teams (South Korea, Japan, Germany, USA, France, Brazil) fight a season of six-bot free-for-alls. Each team is run by an AI "team principal" that buys parts, designs its bot, writes the bot's battle program, negotiates with rivals and votes on rule changes. Nobody pilots live: the battles are simulated from the programs the principals wrote, recorded, and played back in a web viewer.

The point is the season, not a single fight. Teams start with little money and no parts, earn prize money from placement and aggression, read what happened, and change their plans. Later rounds are worth more.

Current state, open problems and the log of what was verified are in [STATUS.md](STATUS.md). The rules are specified in [docs/DESIGN.md](docs/DESIGN.md).

## Quick start

Requires Node 22.

```bash
npm install
npm test                      # engine, arena, season rules, fuzz
npx tsc --noEmit -p .         # type check (viewer: -p viewer)
```

Play a full season with the built-in scripted managers and watch it:

```bash
npm run season -- run --id dry1 --seed 7 --rounds 2 --battles 2
node viewer/build.mjs --season seasons/dry1
node viewer/serve.mjs         # http://localhost:4173
```

Watch the seasons that are checked in (`seasons/s1`, `seasons/s2`):

```bash
node viewer/build.mjs --season seasons/s1 --season seasons/s2   # the last one given opens by default
node viewer/serve.mjs
```

The viewer works on desktop and phone. Next and Prev step through the show; Autoplay runs it at a natural pace. Links have the form `#s1/scene-7`.

## How a season runs

1. **Sponsor draft**: each team picks a sponsor: a free signature part, a unique perk and a style goal that pays a bonus.
2. Each round: a **workshop** (shop, sealed-bid auction for top-tier parts, base-camp upgrades, a league council vote on a rule change), then two battles.
3. Each battle: **pit** (build, free repairs within pit capacity, one 10-word message to one rival, optional deals), **diplomacy** (answer offers, final battle program), the **battle**, **results**.
4. Scoring: placement points, points per knockout, a damage pool, a bonus for the first knockout and a bounty for finishing the leader. Round prize money is proportional to round points.

Deals the league enforces: conditional payments ("hit them", "spare us", vote payments), bonded pacts (at most two rivals per team per battle), wagers, and part trades and loans.

## Running a season with AI principals

The season is a state machine on disk. For each phase it writes one briefing per team and waits for one decision file per team.

```bash
npm run season -- init --id s3 --seed 9 --rounds 6 --battles 2 --carry s2   # --carry gives teams last season's notes
npm run season -- status --id s3            # which decisions are missing
# each principal reads seasons/s3/briefings/<phase>-<TEAM>.md
# and writes   seasons/s3/decisions/<phase>-<TEAM>.json
npm run season -- validate --id s3 --team USA
npm run season -- step --id s3              # advance when all six are valid
```

`tools/season-workflow.js` automates that loop with one agent per team per phase, a clerk that advances the league and a booth that writes commentary. A principal sees only its own briefing and its own notes from earlier phases. `tools/audit_access.py` checks the agent transcripts afterwards for reads outside that boundary.

## Layout

| Path | What |
|---|---|
| `src/engine` | battle simulation: physics, drive, weapons, damage, hazards, scoring |
| `src/arena` | venue and arena generator |
| `src/data` | parts catalog, sponsor perks |
| `src/season` | economy, shop, auction, deals, council, briefings, decision validation |
| `src/lab` | balance lab and fuzzing (`npm run lab -- --n 200 --pool budget`) |
| `src/cli` | `season.ts`, `battle.ts` |
| `viewer` | the web viewer (`build.mjs`, `serve.mjs`, `check-show.cjs`) |
| `tools` | season workflow, season digest (`python3 tools/digest.py seasons/s1`), access audit |
| `seasons/s1`, `seasons/s2` | played seasons: state, show, replays, every briefing and decision |
| `tests` | `npm test` |

## Seasons played

| Season | Format | Champion | Table |
|---|---|---|---|
| 1 | 6 rounds × 2 battles | France | FRA 161.8, USA 154.6, GER 148.8, BRA 125.5, KOR 125.4, JPN 114.3 |
| 2 | 6 rounds × 2 battles, teams carry their Season 1 notes | Germany | GER 162.8, KOR 156.6, USA 140.5, FRA 140.0, JPN 139.2, BRA 107.2 |

Season 1 analysis: [docs/SEASON1-ANALYSIS.md](docs/SEASON1-ANALYSIS.md). Two of its claims are corrected in STATUS.md.
