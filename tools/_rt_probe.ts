import { makeConfig } from '../src/season/config';
import { newState } from '../src/season/state';
import { runSystem, resolveAgent } from '../src/season/phases';
import { checkWorkshop, checkPit, planWorkshop } from '../src/season/decisions';
import { sellPrice, shopPrice, marketPrice } from '../src/season/market';
import { TEAM_IDS } from '../src/shared/types';
const st = newState('p', 3, makeConfig({ rounds: 3, battlesPerRound: 2 }), 'scripted');
runSystem(st);
console.log('phase', st.cursor);
// proto sell
st.teams.USA.inventory = { ch_brawler: 1 };
const c = checkWorkshop(st, 'USA', { sell: ['constructor', 'toString'], buy: [], upgrades: [] });
console.log('proto sell ok', c.ok, c.plan?.fundsLeft, c.warnings);
// duplicate lines
const id = st.round.stock.find((x) => x.startsWith('dr_'))!;
const d = checkWorkshop(st, 'USA', { buy: [{ part: id, qty: 4 }, { part: id, qty: 4 }, { part: id, qty: 4 }] });
console.log('dup lines', d.plan?.buys.length);
// machine shop L3 arbitrage
st.teams.USA.basecamp.machine_shop = 3;
console.log('L3 buy', shopPrice(st, 'USA', id), 'sell', sellPrice(st, 'USA', id), 'offer', st.teams.USA.offers.map((o) => [o, shopPrice(st, 'USA', o, true), sellPrice(st, 'USA', o)]));
// showcase
const sc = st.round.lots.find((l) => l.showcase);
if (sc) console.log('showcase reserve', sc.reserve, 'market', marketPrice(st, sc.part), 'L0 resale', Math.round(marketPrice(st, sc.part) * 0.5));
{
  const s2 = newState('p2', 3, makeConfig({ rounds: 3, battlesPerRound: 2 }), 'scripted');
  runSystem(s2);
  const lot = s2.round.lots[0];
  const decs: any = {};
  for (const t of TEAM_IDS) decs[t] = { buy: [], sell: [], upgrades: [], statement: '', notes: '' };
  decs.USA = { sell: ['constructor'], buy: [{ part: 'ch_bastion', qty: 4 }, { part: 'ch_bastion', qty: 4 }, { part: lot.part, bid: 99999 }], upgrades: ['machine_shop', 'machine_shop', 'machine_shop'] };
  resolveAgent(s2, decs);
  console.log('USA funds', s2.teams.USA.funds, 'inv', s2.teams.USA.inventory, s2.teams.USA.basecamp);
}
