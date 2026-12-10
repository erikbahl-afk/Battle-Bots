#!/usr/bin/env python3
"""Print a compact digest of a season's show.json: what each team bought, fielded, said, agreed and scored.

usage: python3 tools/digest.py seasons/<id> [first_round] [last_round]
"""
import json
import sys

season = sys.argv[1]
lo = int(sys.argv[2]) if len(sys.argv) > 2 else 1
hi = int(sys.argv[3]) if len(sys.argv) > 3 else 99
show = json.load(open(f"{season}/show.json"))


def mounts(build):
    return [f"{face}:{p}" for face, arr in build["mounts"].items() for p in arr if p]


for sc in show["scenes"]:
    t = sc["type"]
    rnd = sc.get("round", 0)
    if t not in ("season_finale", "draft") and not (lo <= rnd <= hi):
        continue
    if t == "draft":
        print("\n== DRAFT")
        for p in sc["picks"]:
            s = p["sponsor"]
            perk = (s.get('perk') or {}).get('name') or (f"-{round(s.get('discount', 0) * 100)}% {s.get('family')}" if s.get('family') else '')
            goal = (s.get('clause') or {}).get('desc', '')
            print(f" {p['order']}. {p['team']} -> {s['name']} ({s['part']}; {perk}; goal: {goal}) \"{p['comment']}\"")
    elif t == "workshop":
        print(f"\n== WORKSHOP R{rnd} venue {sc['venue']['key']} picked by {sc.get('venuePickedBy')}")
        for c in sc["cards"]:
            ups = [u["id"] for u in c["upgrades"]]
            print(f" {c['team']}: {c['fundsBefore']}->{c['fundsAfter']} bought {[b['id'] for b in c['bought']]} sold {[b['id'] for b in c['sold']]} up {ups}\n    \"{c['statement']}\"")
        for a in sc["auctions"]:
            if a["bids"]:
                print("  auction", a["part"], "reserve", a["reserve"], [(b["team"], b["bid"], b["won"]) for b in a["bids"]])
    elif t == "pit":
        print(f"\n== PIT R{rnd}B{sc['battle']}")
        for c in sc["cards"]:
            b = c["build"]
            arm = [f + ":" + str(v) for f, v in b["armor"].items() if v]
            print(f" {c['team']} {b['name']}: {b['chassis']} {b['drive']} {b['motor']} {b['power']} {b['controller']} {b.get('sensor')} | {mounts(b)} | armor {arm} | bays {b['bays']} | changes {c['changes'][:5]}\n    \"{c['statement']}\"")
    elif t == "diplomacy":
        print(f"\n== DIPLOMACY R{rnd}B{sc['battle']}")
        for m in sc["messages"]:
            print(f"  {m['from']}->{m['to']}: \"{m['text']}\" deal={m.get('deal')}")
        for d in sc["deals"]:
            print("  deal", d["from"], "->", d["to"], d["offer"], d["status"])
        for r in sc["reactions"]:
            print(f"  [{r['team']} on {r['about']}] {r['stance']}: {r['comment']}")
        for p in sc["plans"]:
            print(f"  plan {p['team']} '{p['tacticsName']}' {[r['label'] for r in p['rules']]} truces {p['truces']}")
    elif t == "battle_results":
        r = sc["result"]
        print(f"\n== RESULT R{rnd}B{sc['battle']} {r['duration']:.0f}s placements {r['placements']}")
        print("  elim", [(e["team"], e["cause"], e["by"], round(e["t"])) for e in r["eliminations"]])
        print("  pts", {k: round(v["total"], 1) for k, v in r["points"].items()})
        for d in sc["deals"]:
            print("  settled", d["from"], "->", d["to"], d["offer"], d.get("outcome"), "|", d.get("note"))
        print("  pacts", [(p["a"], p["b"], p["kind"], p["outcome"], p.get("by")) for p in r["pacts"]])
    elif t == "round_results":
        print(f"\n== ROUND {rnd} RESULTS")
        for row in sc["standings"]:
            pay = sc["payouts"][row["team"]]
            print(f"  {row['rank']}. {row['team']} score {row['score']:.1f} funds {row['funds']} (payout {pay['total']}: prize {pay['prize']} stipend {pay['stipend']} bonus {pay['bonus']} deals {pay.get('deals', 0)})")
    elif t == "season_finale":
        print("\n== FINALE")
        for row in sc["standings"]:
            print(f"  {row['rank']}. {row['team']} {row['score']:.1f}")
        for r in sc["reflections"]:
            print(f"  {r['team']}: \"{r['text']}\"")
