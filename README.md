# Kunnin’ Kodex

A phone-first Warhammer 40,000 (11th edition, matched play) reference for the owner's army lists:
**Healybois** (Tyranids: Assimilation Swarm, Talons of the Norn Queen), **Norns go Choo Choo** (Tyranids: Talons of the Norn Queen,
Crusher Stampede) and **Solar Dreads** (Adeptus Custodes: Lions of the Emperor, Solar Watch, Might of the Moritoi), the last two from the
owner's IRONBUILT exports, 2000 pts each (the owner's other lists left the app on 11 Dec 2026). It shows each list's datasheets, stratagems and rules in their official wording, made
searchable, and adds no rule interpretations of its own. The app opens on a picker of the lists
(with more than two lists: filters by faction, detachment and disposition, kept on the phone; Random
rolls one of the lists shown). The gear opens Settings: colour schemes, Keep screen on, install help.
Each list opens on Find, and each tab remembers where it was, per list.

Tabs: **Find** (search; Overview: warlord, enhancements, detachments, the army rules, units that can
Deep Strike, uses per battle, Bases & proxies; Phase checklist: the list's triggered rules, their options and abilities phase by phase (each folded),
your turn and your opponent's, to do, active and once per battle, as `verify/derive.js` reads them from the rules text, with tick boxes
and Reset; Strategic reserves: a tick box per unit, its Deep Strike (its Rules line, or the rule or ability that gives it: `GRANTS`) and the running total, pinned, against the limit GW's Strategic Reserves text states (50% of the points limit: 1000 pts at Strike Force), kept per list with Reset; the Ranged, Melee and Abilities overviews) · **Units** (the
roster, stats on each unit's line; one datasheet per unit, laid out like New Recruit's: models, stats with
bases, weapons, abilities, rules, stratagems, keywords) · **Stratagems** (every stratagem of the list's
detachments and the core ones, each with a one-line gist, its timing and which of your units can use it) ·
**Rules** (army and detachment rules, and which unit has which core rule, such as Lone Operative, quoting
the ability when it is conditional; general rules are left out) · **Damage** (a damage calculator, set by hand: the owner's decision, 19 Dec 2026, "just a
calculator … no presets, no rules to tick". It reads no list, unit or rule of the app and nothing reads it: each weapon one line of
wheels (models, A, BS/WS, S, AP, D; A and D are two wheels each, read as one value: dice —, D3, D6, 2D3 … 6D6 and a number, the value
itself with no dice (A 1-40, D 1-20) or what is added (+0…+10), e.g. 2D6+3; a value kept from before that the wheels lack is shown as it is
and said), "+ Weapon" for another; its abilities in a fold
whose line says what is on (Lethal Hits, Sustained Hits X, Devastating Wounds, Anti- Y+, Twin-linked, Torrent, Blast, Melta X, Precision,
Ignores Cover, critical hits and critical wounds on X+, its own modifiers and re-rolls); the unit's rolls in a fold (hit and wound modifiers,
whose total is kept within −1…+1 as Core Rules 02.02.01 says; BS/WS improved or worsened by any amount, kept within 2+…6+; re-roll 1s, failed
rolls or every non-critical; one hit roll, one wound roll, the Command Re-roll); the target as lines of wheels (models, T, Sv, InSv, W, FNP),
"+ Group" for another (a Leader), its rules in a fold (cover, Stealth, −1 Damage, a save modifier, FNP vs mortal wounds, the defender's
Command Re-roll). `calc2.js` works out the exact odds, every combination of dice counted, in a Web Worker; the answer shows the average,
each exact number of models destroyed, "at least N", the attack sequence step by step and, folded, how each roll is made. Its inputs are
kept on the phone, the same for every list.)

**Rules questions** (the ? in the top bar, once an Anthropic API key is saved in Settings): a chat with
Claude that is sent the Core Rules with their errata and FAQs (`rules/core-rules.md`), the rules this app
holds, your list, the screen it was opened on and the question.
The rules part is cached for an hour. The key stays in that browser on that phone and goes only to
api.anthropic.com; the page holds no key, so the public site cannot use anyone's. `ask-style.md` says how
answers should look (edit it to change them). `ask.js` makes the calls with the official SDK, bundled in
`vendor/` (@anthropic-ai/sdk 0.131.0, MIT), so no third-party script loads at run time.

On 11 Dec 2026 every other list left the app (the owner: “Clean wipe, only leave in Norns go Choo Choo and Healybois for now”;
git history and verify/sources/fixtures keep them). Their nine factions without a catalogue (Orks, Imperial Knights, Thousand Sons,
Adeptus Mechanicus, Emperor's Children, Chaos Knights, Ultramarines, Chaos Space Marines and Necrons) left with them (the owner: “Ship lists
first”; their 9 Dec databases come in the next update): a phone import of one is refused with “faction Orks is not in the app yet: the app
imports Adeptus Custodes, Chaos Daemons, Dark Angels, Tyranids and World Eaters lists”, and nothing of it is built. The datasheets those lists
held of the factions that stay (Adeptus Custodes, Chaos Daemons, Tyranids) are kept as read rows (verify/sources/rows). Older lists (Cooking, Hurrdurr, oioioi, Nidzillas, Purge Freeblade) left the app on 17 Oct 2026; they
are in the git history, and `import-nr.js --reuse` can take their signed-off notes for the same datasheets.

| File | What it is |
|---|---|
| `data.js` | the armies, plus the faction and core rules they use, as tables (`docs/tables.md`): each list's unit entries hold what the list chose and name their datasheet in `DATASHEETS`; `verify/columns.json` says where every column comes from |
| `ask.js`, `ask-style.md`, `vendor/` | the rules-question chat, how its answers should look, and the Anthropic SDK it uses |
| `rules/core-rules.md` | a text copy of the Core Rules with errata and FAQs as Wahapedia publishes them, for the chat (`python3 -I verify/rules-text.py verify/.cache/waha/core.html rules/core-rules.md` refreshes it) |
| `calc2.js` | the damage calculator's engine: the attack sequence (section 05 of the Core Rules) as exact probabilities, one pure file for the page, its Web Worker and the gate (`verify/calc2-test.js`) |
| `effects.js` | the catalogue of effects and conditions the boxes of data.js `BOXES` are read with: what each box does and the GW words that state it (shared by the app and `verify/`; `verify/effects-extract.js` reads the rules with it into data.js `BOXES`, which place a unit's lines under its weapons, its "When targeted" lines and the lines under its profile; until 19 Dec 2026 the Damage tab's boxes too) |
| `import.js` | the list import: a New Recruit JSON export becomes a list only when every unit, option, enhancement and detachment in it is one data.js already has (by the ids your committed exports have shown, the `NR_IDS` table `verify/import-ids.js` writes into `data.js`; a selection under an id no export has shown is found by its exact New Recruit name, or refused, named); checked by the gate (`verify/import-test.js`) against every export in `verify/sources/nr-json/` |
| `app.html` | the app (published as the Claude artifact as-is, with `data.js`, `calc2.js`, `effects.js`, `import.js`, `verified.js`, `fonts/`) |
| `build.js` | builds `index.html`, `version.json` and the `sw.js` stamp; refuses unless the gate passed |
| `verify/` | the gate: every fact checked against its source before a build (see below) |
| `verify/tables.js` | the tables: `--write` converts lists written in full (the import's form, or from another branch) into references to `DATASHEETS` and writes `RULE_OPTIONS` / `GRANTS`; the gate checks data.js is in that form, every column has a source, and every AI-written gist / def matches the text it was written from (`docs/tables.md`) |
| `index.html` | generated: `app.html` wrapped as a full page with the home-screen tags |
| `sw.js`, `manifest.webmanifest`, `icon-*.png`, `fonts/` | home-screen install and offline support (Atkinson Hyperlegible Next for text and Barlow Condensed for headings and numbers, both OFL) |
| logo | the riveted KK plate: `icon-*.png` for the home screen, and drawn in `app.html` for the home header (in the picked colour scheme) |
| icons | in `app.html`: the tabs and rows (clipboard-list, list-checks, users, zap, scroll, telescope, swords, hourglass), the settings gear and the dice from [Lucide](https://lucide.dev) (ISC License, notice next to them) |
| `verified.js` | generated by the gate: what was checked, shown in the app under "Checked", and the columns and steps the "How the app works" diagram draws |

## Adding or updating a list

The facts come from New Recruit, never typed by hand:

1. In New Recruit, export the list as PDF. Then
   `pdftotext -layout list.pdf verify/sources/nr/<id>.txt` and note the PDF's sha256 in
   `verify/sources/README.md`.
2. `sh verify/fetch.sh` (GW's documents and Wahapedia pages; cached in `verify/.cache`. BSData is not used).
3. `node verify/import-nr.js verify/sources/nr/<id>.txt <id> --write` puts the army into `data.js`:
   every unit, model, wargear line, stat, weapon profile, ability, keyword, rule and points value
   from the PDF, with the rules wording (bold keywords, bullets) taken from Wahapedia's datasheet
   and matched word for word to New Recruit's. Updating a list that is already in `data.js` keeps
   the unit ids and every hand-written part (phase tags, weapon footnotes) of what hasn't changed.
   A datasheet that another list (or an older data.js, `--reuse <file>`) already has lends its signed-off
   phase tags and footnotes where the words are the same. Units with two characters attached (a
   Warboss leading and a Bigboss supporting the same Breaka Boyz) are one unit. With `--write` it also
   writes the "+" marks (a value New Recruit shows otherwise than GW's datasheet, named as the rule that changes it: `verify/marks.js`), and makes the list's units references to their datasheets (`verify/tables.js
   --write`: a datasheet another list has is shared). It lists what it cannot know in `verify/out/import-<id>.md`.
4. Write those parts: phase tags, weapon footnotes (`mods`) and auras, a missing detachment or
   rule (from Wahapedia/GW), stratagem gists. That is the only part that needs judgement. An ability's tags and
   "When targeted" line go on its datasheet's row in `DATASHEETS`; footnotes and auras on the row of the rule they read
   (`docs/tables.md`, Readings: write them on the unit in the old form, `node verify/tables.js --expand`, then `--write`
   moves each to its row). A new gist, def or reading: `node verify/tables.js --stamp` (after checking it against its
   text) records the fingerprint of the text it was written or read from.
5. `node verify/run.js` until it passes. It checks the list against the PDF or export, GW's datasheets (Wahapedia) and GW's texts;
   renders every screen at 390 and 320px; shows any screen change (accept with `--accept` after
   reading the diff); and lists every judgement the app adds that has no sign-off yet. Those are
   reviewed (`verify/review/`, then `node verify/approve.js verify/review/result-<name>.json`).
6. `node verify/import-ids.js --write` (the ids of your exports the in-app import looks selections up by) and `node verify/derive.js --write` (the Phase checklist table, CHECKLIST: the gate fails while it is out of date). Bump `VERSION` in `data.js`, `node build.js`, commit and push; republish the artifact.

The New Recruit PDF (not the copy-paste text export) is the input on purpose: it names every models line
with its wargear, and it is New Recruit's own calculation, which the gate compares with GW's datasheets
(verify/numbers.js, verify/keywords.js, verify/words.js, verify/marks.js), so a mistake in either shows.

`node verify/import-nr.js <txt> <id> --fresh` followed by `node verify/import-diff.js
verify/out/import-<id>.js <id>` shows what a clean import and `data.js` disagree on (for both lists:
nothing but bold/italic placement and two New Recruit typos recorded in verify/deviations-nr.json).

## Home-screen install

GitHub Pages serves this repo at `https://marastefanic-cmd.github.io/warhammerapp/`
(Settings → Pages → Deploy from a branch → `main`, `/ (root)`). Open that URL in Safari →
Share → Add to Home Screen. The installed app fetches the newest version every time it opens
(network-first service worker, plus a `version.json` check when it comes back to the
foreground), so it never needs reinstalling.

## Where the text comes from

- Units, weapons, abilities, points: the New Recruit export or PDF, checked against GW's datasheets as
  Wahapedia transcribes them (profile numbers: `verify/numbers.js`; keywords: `verify/keywords.js`; ability words:
  `verify/words.js`; points, per copy and unit size with GW's wargear costs: `verify/points.js`, from GW's rules site where its page is
  saved, verify/sources/gw-site.json). BSData (the community data New Recruit is built from) was a third source
  until 22 Nov 2026; the app no longer reads it (docs/tables.md, Sources).
- Base sizes: as the New Recruit PDF prints them (the owner's rule, 18 Oct 2026), also where GW's
  base size guide lists another size for a model.
- Rules wording: Games Workshop's newest official documents (Core Rules, Universal Rules
  Updates), or Wahapedia where GW has published none yet (the Orks pages).
- The app's own aids (gists, footnotes, phase tags, which units a stratagem fits) are each read
  against the rule they rest on and signed off; a changed rule voids its sign-off.
