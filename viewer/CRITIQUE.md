# Iron Summit viewer: first-time-viewer critique

What I reviewed: the static snapshot at `/tmp/claude-0/s/327155664304/scratchpad/pub2` (season "reh1", 2 rounds × 2 battles, 28 scenes), served locally at 1280×720 (main target), with spot checks at 1920×1080 and 390×844.
Evidence folder: `/tmp/claude-0/s/327155664304/scratchpad/critic/`. It contains `s1280/` (every scene), `bottom/` (overflowing scenes scrolled to the bottom), `battle/` (replay frames), `auto/` (autoplay captures), `ctl/` (controls), `s1920/` and `sphone/`.
No console errors or page errors came up in any run (walk, battles, controls, the full autoplay).

## Top 10 problems (worst first)

1. **The title is decided by scoring rules the viewer never explains at the moment they matter.** (Scenes 26, 27, 28)
   - Evidence: `.../critic/s1280/scene-26.png`, `.../critic/s1280/scene-28.png`
   - What is wrong: Brazil wins 3 of 4 battles and France wins only 1, yet France is champion, 59.3 to 57.3. France's win came from KO points (9.2), a bounty (3.5, for finishing the leader Brazil) and the ×1.15 round multiplier. All of this is hidden in the column abbreviations PL/KO/DMG/BTY and in the scene 1 fine print.
   - The decisive moment, France finishing the leader Brazil at 1:01 of R2B2 for a bounty and the title, gets no call-out anywhere.
   - Suggested change: on battle results and the finale, add one plain sentence that explains the swing, for example "France took the title by finishing leader Brazil (+3.5 bounty) and landing 4 finishing blows; Brazil's 3 wins were worth less." In the battle itself, flag the bounty KO as "BOUNTY: leader down".

2. **Deals and truces contradict each other across scenes, so diplomacy reads as meaningless.** (Scenes 11, 12, 13)
   - Evidence: `.../critic/s1280/scene-11.png`, `.../critic/battle/r1b2-t1.png`, `.../critic/bottom/scene-13.png`
   - Scene 11 shows JPN→KOR "Mutual restraint until the field thins", and KOR ACCEPTS.
   - At 0:01 of the battle a "TRUCE OVER: KOR and JPN are enemies again" banner appears, and the feed says "KOR / JPN truce broken".
   - The results Truce Ledger then calls the same pact "one-sided truce · EXPIRED at 0:00". The KOR/USA and KOR/FRA pacts likewise read "truce broken" in the arena feed but "EXPIRED" in the ledger.
   - A viewer cannot tell who betrayed whom, or why a mutual pact became one-sided.
   - Suggested change: use one vocabulary for the same event in every scene (broken / expired / exploited / honoured), with the actor named. When a truce ends instantly, say why (for example "KOR's battle plan had no truce with JPN").

3. **Truces and deals are invisible in the arena until they end.** (Scenes 12, 20, 25)
   - Evidence: `.../critic/battle/r1b2-t8.png`, `.../critic/battle/b3-02.png`
   - During R1B2, four truces are in force, but the team panels' deal slot is empty for every team and nothing links allied bots. You only learn a truce existed when the "truce broken" toast fires.
   - Payment deals do show in the panels ("PAYING BRA 20 cr hit 0/30 to be spared"), but "hit 0/30" is unexplained jargon.
   - Suggested change: show active truces in each team panel from 0:00 (for example "TRUCE w/ JPN, USA"). Draw a faint tether or matching badge between bots under truce. Reword the counter as "BRA damage to KOR: 0 of 30 allowed".

4. **The phone layout breaks the battle completely.** (Scene 7, and every battle scene)
   - Evidence: `.../critic/sphone/scene-07.png`
   - At 390×844 the six team panels take the full width and the arena becomes a column about 60 px wide, with "PLAY BATTLE" cut to "PLA / BATT" and the clock clipped.
   - The results table also loses its PTS column off the right edge (`.../critic/sphone/scene-08.png`).
   - Suggested change: on narrow portrait screens, stack the arena full-width on top and collapse the team panels into a compact two-column strip underneath, or a horizontal scroller. Let the results table scroll sideways or drop the BOT column.

5. **The live points in the team panels point to the wrong leader mid-battle.** (Scenes 7, 12, 20, 25)
   - Evidence: `.../critic/ctl/scrub-drag.png`
   - At 1:29 of R1B2 the panels show JPN 11.0 (JPN has been dead since 0:40) and BRA 2.5 (BRA is about to win). A newcomer reads the big number as "who is winning".
   - The hull, energy and heat bars, and the row of coloured pips, are unlabelled. The pips only explain themselves on mouse hover.
   - Suggested change: either label the number "battle pts (so far)" and add a placing (for example "3rd · out"), or show "alive / out" and the current rank instead. Give the pips a one-time legend in the battle intro, or drop them.

6. **The workshop buries what makes each team different under identical shopping lists.** (Scenes 3, 16)
   - Evidence: `.../critic/s1280/scene-03.png`, `.../critic/bottom/scene-03.png`
   - All six teams bought the same core (Brawler, 4WD, Brushless 4 kW, Lead-acid, Club-spec, Circular saw, Mild steel, foam), each 9 to 10 lines long. The only differences are one weapon or one armour line, and these look like every other line.
   - At 1280×720, USA, FRA and BRA are entirely below the fold. Autoplay scrolls there, but for manual viewers they simply do not exist.
   - Suggested change: collapse the shared core into one line ("Standard brawler kit · 840 cr") and highlight each team's distinctive buys (weapon, armour type, module, private offer). Then all six cards fit on one screen.

7. **Battle intro gets 9 s on autoplay; arena notes are dense, mention map coordinates and repeat each battle.** (Scenes 4, 9, 17, 22)
   - Evidence: `.../critic/s1280/scene-04.png`
   - Autoplay leaves this scene after 8.9 to 9.1 s. It holds a hazard map, three dense paragraphs (with lines like "Map: (0,0) is the NW corner, x runs east, y runs south; centre at (17, 11.5)") and a lineup. That text is meant for the AI, not a viewer.
   - All four venues are "Refinery" with near-identical copy, so nothing tells you what is special about this arena.
   - The map does not label its hazards: the HAZARDS chips name pits, flame vents and oil, but nothing ties a chip to a symbol on the map.
   - Suggested change: replace the paragraphs with a legend keyed to the map icons and one line on what is new about this arena. Give the scene 15 to 20 s, or keep 9 s once the text is cut.

8. **The battle camera often frames empty floor or the wrong part of the arena, and damage numbers pile up.** (Scenes 7, 20)
   - Evidence: `.../critic/battle/b3-03.png`, `.../critic/battle/b1-06.png`, `.../critic/battle/b1-13.png`, `.../critic/battle/b1-03.png`
   - In R2B1 from 0:06 to 0:10 two fights happen in opposite top corners. The camera stays fully zoomed out, so the bots are about 20 px and their name tags and damage numbers stack into an unreadable pile ("JP", "-125", "BRA", "FRA", "-45").
   - On kills, the camera zooms hard onto the arena edge, so a third of the frame is the off-arena void (b1-06, b1-13).
   - Floating damage numbers draw over the clock ("-354" under 0:09.8) and over name tags ("-173 -334" over USA/GER in b1-03).
   - Suggested change: when fights are split, follow the more important fight (leader, lowest hull, or bounty target) and show the other in a small inset. Clamp the zoom so it never shows beyond the wall. Merge damage ticks per target into one rising number, and keep them out of the clock area.

9. **Battles end abruptly: no winner card in the arena, then auto-advance after 3 s, even if you only clicked "Play battle".** (Scenes 7, 20)
   - Evidence: `.../critic/battle/b1-13.png`, `.../critic/battle/b3-17.png`
   - The last frame shows the final KO toast. The "BRAZIL WINS" moment only appears on the next scene.
   - Clicking the in-arena "PLAY BATTLE" button silently turns on global autoplay (the bottom button flips to PAUSE). A "NEXT 3s" countdown then carries you away from a battle you meant to watch on its own.
   - R1B1 lasts 20 s in total. Four of six bots die between 0:09 and 0:14, during which the replay slows a little (the clock ran about 1 s per 2 s of wall time). That is still too fast to take in.
   - Suggested change: hold a 3 to 4 s winner card in the arena ("BRAZIL WINS · Samba Sawblade · 19.1 pts"). Make "Play battle" play only the battle, without arming the show autoplay. Give each KO a 1.5 to 2 s slow-mo or freeze with a short replay.

10. **The bot evolution and "what they learned" are told in text, but the visuals are too small to show it.** (Scenes 5, 10, 18, 23, 28)
   - Evidence: `.../critic/s1280/scene-18.png`, `.../critic/s1280/scene-05.png`
   - The schematic is the one place you can see a bot change. Its weapon labels render about 8 px per line (measured), "FRONT" renders at 4 px, and the R1·B1 → R2·B1 thumbnails are about 60×24 px with 10 px captions.
   - At 1920×1080 the pit fills only the top half of the screen and the schematics do not scale (`.../critic/s1920/scene-05.png`).
   - Plans change between battles (for example KOR goes from Seoul Hammer to Seoul Opportunist to Seoul Shove), but the plans section lists rules without marking what is new.
   - Suggested change: make the schematic the hero of each pit card, at least twice the size with 11 px or larger labels, and put the before/after side by side at a readable size. In the battle plans, mark new or removed rules with +/− the way the parts list already does.

## Smaller issues

- Topbar repeats the title: "IRON SUMMIT — REH1" appears in the brand area and in the crumb on scene 1, and "reh1" is an internal ID, not a viewer-facing name.
- On scenes 7, 12, 20 and 25 the crumb repeats "R1 · BATTLE 1 ROUND 1 · BATTLE 1 — …".
- Bot names are truncated in battle panels ("Seoul B…", "Katana …") and in results ("CREME BRULEE P…") at 1280. In the 1920 battle the panels are mostly empty, so the space exists.
- In the placings table the "KO" column holds points (6, 2.3, 9.2), but readers will take it for a count of knockouts. The tables right beside it use "KOS" for actual counts.
- Results headers PL / DMG / BTY / PTS have no expansion or tooltip. Neither do the damage matrix axis label ("DEALT ▶ ▼ BY", 9 px) or the ▲5 / ▼3 rank-change arrows (10 px).
- Several terms are never explained: "Counted out" (KOR, R2B2), "SUDDEN DEATH" under the clock, "Ring closes 1:16 → 1:58", the passivity warning, and "merit mode".
- The pit "WEAR" percentages (for example "Mild steel (F) 0%" in red, "+150 fixed") do not say whether the number is remaining condition or damage, or what "+150 fixed" is fixed in.
- In battle intro 2, the lineup shows 49% to 85% with no explanation that it is hull carried over from the previous battle.
- On R2B1/R2B2 results the same deal sentence appears three times on one screen: in the "Cash on delivery" award, in Deal settlements and in From the Booth.
- Round 1 results are titled "ROUND POINTS", while the season standings beside them show the same numbers in round 1. That is fine, but the scene 27 bars are round-only while its chart is cumulative, and nothing says so.
- Round intro 2 shows "POINTS ×1.15" as a red badge with no explanation.
- Round intro 2 says "KOR picks the venue … revealed in workshop", but Refinery is picked again, so all four battles are Refinery. The draft is a non-event.
- Keyboard: ←/→ and Space work. Home, End, PageDown, "?" and Escape do nothing, and nothing on screen lists the shortcuts. PageDown does not scroll overflowing scenes.
- `#scene-99` silently shows scene 28 and `#scene-0` shows scene 1. That is fine, but the hash is not normalized.
- After a scrubber drag the battle sits paused with no paused indicator on the arena. The bottom button still reads "AUTOPLAY", so it is unclear whether the replay is running.
- Flame vents look like grilles that turn into fireballs, and nothing labels the hazard during the battle. Pits are clear.
- At the start of every battle, a flame vent's fireball sits beside the "PLAY BATTLE" button and competes with it.
- Phone (390×844): the speed buttons and the scene counter or timeline disappear entirely, and the topbar title truncates to "IRON …".
- At 1920×1080 the pit and results scenes leave the bottom 40 to 50% of the screen empty. The layout does not use the extra height.
- Team statements reuse a narrow vocabulary ("keep our word", "finish politely", "precision") in nearly every card. This is a data problem, but the viewer gives them hero-size type, which magnifies the sameness.
- In R2B2 KOR and BRA each paid the other 20 cr for "spare", a net-zero deal, and KOR was counted out at 0:18 anyway. The viewer reports both payments without noting that they cancel out.

## What works and should not be changed

- The bottom control bar: Prev, Autoplay, Next, speeds, the per-scene timeline strip with battle segments tinted, and the "n / 28" counter. It is clear and consistent across all scenes.
- Autoplay scrolls overflowing scenes slowly so their content is seen (max scrollTop matched content height on scenes 3, 6, 11, 15, 16, 19, 21, 24, 26 and 28), and it waits for the whole battle before advancing.
- The intercepted-transmissions layout: sender → recipient with flags, the quoted message, the deal box with an ACCEPTED/DECLINED stamp, and the recipient's private reaction underneath. This is the best storytelling device in the show.
- R2 pit cards with "+ new part" chips, struck-through removed parts and yellow-glow highlights on the schematic (scene 18). This is the right idea for showing evolution, and it only needs to be bigger.
- The in-arena KO lower-third ("KNOCKOUT · Katana Brawler · JPN — finished by BRA"), the kill feed, and the dead-team panels greying out with "6th · KNOCKOUT 0:09 · by BRA".
- Damage matrix plus the "standings over time" line chart with end labels. These let you see the France surge and the Korea flatline at a glance.
- Team identity: consistent team colours, flags and three-letter codes on bots, panels, tables and charts. Who is who is never in doubt at 1280 or larger.
- The finale "team principals look back" reflections with R1→R2 bot thumbnails. That content is strong; keep it (but see #10 on size).

## Autoplay timing (1×, 1280×720, measured by polling the scene counter every 250 ms)

| Scene type | Count | Dwell each (s) | Verdict |
|---|---|---|---|
| Season intro (1) | 1 | 45.1 | OK, slightly long for its content. |
| Round intro (2, 15) | 2 | 32.7 / 45.1 | OK. |
| Workshop (3, 16) | 2 | 45.1 | Long but needed while lists are this long. With #6 fixed, 30 s would do. |
| Battle intro (4, 9, 17, 22) | 4 | 8.9–9.1 | Too fast to read the arena text or map. |
| Pit (5, 10, 18, 23) | 4 | 45.0 | Drags on scenes 5 and 10 (all cards say "unchanged / debut"). Fine on 18, where changes exist. |
| Diplomacy (6, 11, 19, 24) | 4 | 45.0 | Reasonable; it scrolls 380–600 px of plans. The plans text is too dense to read in the remaining time. |
| Battle (7, 12, 20, 25) | 4 | 28.7 / 116.8 / 70.4 / 76.2 | Equals replay length plus about 8 s. Too fast at the kill clusters in R1B1. |
| Battle results (8, 13, 21, 26) | 4 | 30.6 / 37.4 / 45.0 / 44.9 | OK. |
| Round results (14, 27) | 2 | 21.0 / 23.4 | Slightly short for payouts plus chart plus sponsor. |
| Finale (28) | 1 | Autoplay stops here and the button resets to AUTOPLAY (it was still on scene 28 after 90 s). | OK. |

**Total running time, scenes 1–27: 1103 s (18 min 23 s).** Add however long the viewer lingers on the finale; with about 40 s for it, the season runs about 19 min at 1×. The fixed-length talky scenes (pit and diplomacy, 8 × 45 s = 6 min) cost more than all four battles combined (4 min 52 s).

## My five-sentence story (from the viewer alone)

Six AI teams all built near-identical saw-armed "Brawler" bots, and Brazil's Samba Sawblade won the first three battles: a 20-second blitz, a 1:47 survival duel against USA, and a pit-heavy R2B1. Korea was knocked out within the first 20 seconds of every battle and finished last on 6.5 points, despite paying Brazil 20 cr twice to be left alone. Brazil "exploited" a truce with France in R1B2, and Korea's truces with Japan, USA and France ended almost as soon as the battle started. In the final battle France's Creme Brulee Proto finished all five rivals, including leader Brazil, and with the round-2 multiplier overtook Brazil 59.3 to 57.3 for the title. Germany climbed to third on the last battle, edging USA by 0.1 points.

**Checked against `season/show.json`:**

- **Matches:**
  - Final standings: FRA 59.3, BRA 57.3, GER 23.2, USA 23.1, JPN 18.8, KOR 6.5.
  - Winners: BRA ×3, then FRA in R2B2.
  - First eliminated: R1B1 JPN 9.4 s, R1B2 GER 13.2 s, R2B1 KOR 12.7 s, R2B2 KOR counted out 18.1 s.
  - Deals: KOR→BRA payment paid in R2B1 and R2B2, BRA→KOR paid in R2B2, JPN→KOR bonded pact declined in R2B1.
  - Pacts: FRA–BRA exploited by BRA in R1B2.
- **Where I got it right only by guessing:**
  - Why France won with 1 win: the data's `points` breakdown (placement / KO / damage / bounty) explains it, but the viewer never says it in words.
  - That the KOR/JPN pact was one-sided: the data has `kind: onesided, outcome: expired, t: 0`. The diplomacy scene showed a mutually worded message accepted by KOR, so the viewer misled me (#2).
- **Data the viewer under-delivers:**
  - `scenes[*].plans[*].truces`: who each team intended to spare. It appears as a badge on the plan card in diplomacy (for example "TRUCE BRA") but never in the arena.
  - `result.highlights`: for example "BRA is warned for passivity: it takes extra damage until it lands a hit" and "JPN grabs the overcharge crate". These flash by as toasts and are absent from the results screen.
  - `finale.reflections`: the only real "what we learned" text in the data. It appears only at the very end, below the fold. The Germany reflection ("France kept breaking its word") and the Japan reflection ("Brazil's broken truce") refer to events the viewer never made legible as betrayals. GER's claim about France is not visible at all, since the only FRA→GER message was ignored by GER.
  - There is no per-round "lesson learned" field in show.json. Between battles, "learning" shows only in workshop and pit statements and plan renames. The viewer could show plan diffs to make it visible (#10).

## What I verified by looking vs. what I inferred

**Verified by viewing screenshots:**
- All 28 scenes at 1280×720, plus the bottoms of 8 overflowing scenes.
- R1B1 every 2 s and R2B1 every 4 s of replay, plus 5 scrubbed R1B2 frames.
- Scenes 1, 5, 7 and 26 at 1920, and scenes 1, 5, 7 and 8 at 390×844.
- The scene menu, and the result of a scrubber drag.

**Verified by measurement or DOM:**
- Autoplay dwell times and scroll depth.
- Rendered SVG label heights in the pit schematics (about 8 px per line; "FRONT" 4 px).
- Keyboard behaviour: ←/→ and Space work; Home, End, PageDown, ? and Esc do nothing.
- Scrubber is an `<input type=range>` from 0 to the battle duration.
- "Play battle" flips the global button to PAUSE.
- Zero console errors.

**Inferred, not directly observed:**
- That KO slow-mo exists and is short. I saw the replay clock lag wall time by about 1 s around kills; I did not read the source.
- That the 45 s dwell is a cap rather than content-scaled. Every dense scene sat at exactly 45.0 s.
- That the empty battle deal slots during R1B2 mean truces are never rendered there. I checked five timestamps, not every frame.
- I did not watch R1B2 or R2B2 end to end at 1×; I sampled them.
- I did not test 0.5×, 2× or 4× effects on autoplay dwell.
