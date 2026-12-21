# Verification sources

Everything the app states as a fact is checked against these, mechanically, before a build.

## Committed here (the owner's packet)
| file | from | sha256 of the original PDF |
|---|---|---|
| packet/core-stratagems.txt | Core_stratagemy.pdf | d62979edcfd0323c1d3382a6d238f0f87b312fb07f103125ecbccdb6bd96e5a8 |

Text made with `pdftotext -layout <pdf> <txt>` (poppler).

The owner's New Recruit PDFs (nr/<list>.txt) left with their lists: on 11 Dec 2026 the owner removed every built-in list but Healybois
and Norns go Choo Choo ("remove invalid lists in general actually. Clean wipe, only leave in Norns go Choo Choo and Healybois for now").
Neither of the two has a PDF text here (`verify/nr.js` checks them against their exports); git history keeps every removed list's PDF
text, export, hand file and snapshot (the last commit with them: c8d8df2).

## fixtures/ (test-only, never a list of the app's)
The removed lists as test fixtures, so the gate's checks written on them keep their coverage: lists-2026-12-11.data.js is data.js as it
was on 11 Dec 2026 (c8d8df2, byte for byte), and nr-json/ those lists' New Recruit exports as they were (25 files). (verify/calc-test.js
ran the retired Damage tab's screen cases on that data.js until 19 Dec 2026); verify/import-test.js holds each fixture export to the fixture's
list (section 2) and runs sections 3 to 8 on it; verify/build-parity.js holds each fixture export to the fixture's list (P1, P3) and runs F
and N on it. No screen shows them, and verify/import-ids.js, verify/reimport.js and verify/nr.js read only nr-json/. agree-fixture-infernal-lance.json
is verify/agree.js's end-to-end case's detachment (Chaos Knights, Infernal Lance: Malefic Surge), its BOXES and reader2's readings of it.

## Downloaded into verify/.cache (not committed), see verify/fetch.sh
- Games Workshop's official PDFs: Core Rules, Universal Rules Updates, Faction Packs, the Event Companion (base sizes)
- Wahapedia faction pages (the sha256 of each page's text is recorded in verify/provenance.json; a change means a rules update to review) and the datasheet pages of waha-datasheets.txt

- GW's rules site (https://40k-rules.warhammer-community.com/en, "Warhammer 40,000: Rules, Updates and Points", which replaced the
  Munitorum Field Manual on 9 Dec 2026): saved by hand from a real browser (the site refuses curl with a bot check) into
  verify/.cache/gw-site/<slug>.txt, each page listed with its URL, when it was saved and its sha256 in gw-site.json (below). GW's Deathwatch pages
  (points, and rules updates v1.7) the owner saved as PDFs (print to PDF, 13 Dec 2026): their text made with verify/gw-site-pdf.py, each PDF's
  sha256 and the command in gw-site.json (pdf); the PDFs themselves are the owner's, not committed:

| page | the owner's PDF | sha256 of the PDF | text made with |
|---|---|---|---|
| gw-site/deathwatch.txt | deathwatch-points.pdf (6 pages) | 271a5dbe363d66a1af67f08ac708ae9608173fe0daae8dce8eb4e9ae20499cfa | `python3 -I verify/gw-site-pdf.py deathwatch-points.pdf verify/.cache/gw-site/deathwatch.txt --columns` |
| gw-site/deathwatch-updates.txt | deathwatch-updates.pdf (1 page) | c2fde1de735558e8e4289ed9d3a5a9cef03aa0fd45fe7fd7d9d7de569e6a02a9 | `python3 -I verify/gw-site-pdf.py deathwatch-updates.pdf verify/.cache/gw-site/deathwatch-updates.txt` |


BSData (wh40k-11e) is not a source: the owner's decision of 22 Nov 2026. Nothing is fetched from it or from a copy of it.

## gw-struck.json

The words GW's Faction Pack PDFs print struck through (deleted), which the cached pdftotext texts keep as live text: per pack PDF in
verify/.cache/gw (its sha256), each run of struck words with the words around it on its line. Written by
`python3 -I verify/gw-pack-struck.py --write` (pdfplumber; the version is recorded): a thin line through the middle of a word. The owner's
decision of 13 Dec 2026: where a Faction Pack PDF and GW's rules site disagree, the app follows the PDF, its struck words read as deleted.
verify/texts.js (check STRUCK) fails on any app text of the pack's faction that still holds them.

## gw-site.json
The pages of GW's rules site the gate reads (verify/gw-site.js): each faction's points page (units, their costs per model count and per
copy, wargear costs, LEADER / SUPPORT units, detachments with their Detachment Points, Force Dispositions, tag and enhancement points), its
rules updates page, the Core Rules and the update log. `node verify/gw-site.js` (and verify/fetch.sh) checks each cached page against its
sha256; a page that differs is GW's change, to read before recording it again. A faction whose page is saved has `gwSite` in
factions.json (and `gwSiteNames` where the site names a datasheet otherwise: the Chaos Daemons' four Soul Grinders are its one SOUL
GRINDER): its points, Detachment Points, Force Dispositions and enhancement points are the site's (verify/points.js, verify/catalog.js,
verify/texts.js, verify/dispositions.js), and Wahapedia, which catches up later, is held to them, each difference declared in
verify/deviations-gw-site.json with the site page and line (verify/gw-behind.js; a declaration nothing matches fails, so they go when
Wahapedia catches up). The owner's lists get GW's points (verify/gw-reprice.js, run by verify/from-json.js; builder.js for a catalogued
faction): the export's points are kept beside them (ARMIES gwPoints), and a list GW's points put over its limit says so (ARMIES illegal).

## Are these still the newest? verify/currency.js (run by hand)
It compares today's sources with what the last verification used and writes verify/out/currency.md;
it never changes the app.
- gw-downloads.json: GW's Warhammer 40,000 downloads list (English) at the last verification
- waha-baseline/: the text of the Wahapedia faction and core rules pages at the last verification
  (made by waha-extract.py), so new errata and FAQ boxes show as a diff

After the app is updated to new sources and `node verify/run.js` passes, `node verify/currency.js
--accept` makes today's sources the baseline.

## waha-datasheets.txt
The Wahapedia datasheet pages fetch.sh downloads (`<faction> <Page-Name>`): verify/choice.js reads
their pick-one markers and verify/import-nr.js their wording. The importer adds the units of a new
list to it.

## nr-json/
The owner's New Recruit JSON exports of the app's lists (healybois.json; the removed lists' are in fixtures/nr-json). They are the only source of New Recruit's
ids: verify/import-ids.js writes data.js NR_IDS from them, and the in-app import looks a selection up by an id they have shown, else by its
exact New Recruit name. u-w0t-m8.json (20 Dec 2026) is the owner's New Recruit export of U w0t m8? (Necrons) of 28 Oct 2026, the same file
byte for byte as fixtures/nr-json/u-w0t-m8.json (sha256 d64a90e2ee9298e58bfac0e8bbffd0f58b14ece0d8c4f622eef70a7d35c2fce2; git 8a9d35b), the list
built in again by builder.js from the Necrons catalogue; hand/u-w0t-m8.json its source line, "New Recruit, exported 28 Oct 2026 (JSON)".

## import-madeup/
Made-up New Recruit-shaped exports of a catalogued faction (not the owner's lists): units, enhancements and detachments no list has,
their ids made up so the import finds them by exact name. verify/import-test.js (section 6) builds them as the phone does and holds
what they must give: Murder-Forged Entity's DAEMON, Gateways to Glory's MOBILE, the Defiler's excruciator cannons swap (the full swap
built, a half swap refused), a detachment named by Wahapedia's heading (Possessed Slaughterband). helbrute-armoury.json is a
Helbrute carrying every weapon its WARGEAR OPTIONS name, a library the test takes each loadout from (every option and mix built, the
illegal ones refused with their reason); cult-of-blood-helbrute.json a Cult of Blood list with a Helbrute's multi-melta swapped for a
twin lascannon and Bloodletters and Bloodcrushers: refused, GW's army rule Pact of Blood (no BLOOD LEGIONS unit outside a detachment that
states otherwise; import-test section 8); cult-of-blood-helbrute-no-blood-legions.json the same list without its Bloodletters and
Bloodcrushers (1755 pts): built, and the list the value cases change (Lord Invocatus's Bolt pistol at BS 2+: GW's value and the note);
the Daemonic Icon's Ld given otherwise is the first list's Bloodletters, the list made Khorne Daemonkin in the test: refused. tzeentch-keeper-of-secrets.json is the owner's Tzeeeeentch export with a Keeper of Secrets of the
Chaos Daemons catalogue in place of a Lord of Change, its melee AP one better than GW's (the reviewer's case): refused, as an unread
aura of its own could give it.
custodes-solar-watch.json is the owner's Lite Knights export in Solar Watch (Reconnaissance), a detachment read without a list (7 Dec 2026,
verify/catalog-armies.js), with a Shield-Captain carrying Sally Forth and Custodian Guard with the Auric Eagle upgrade, their selections
from the catalogue's export-shaped roster (verify/out/catalog/adeptus-custodes.roster.json, `node verify/from-waha.js adeptus-custodes`);
its Moritoi enhancements gone (the Galatus's Warblade GW's again), the Caladius and a Telemon out: built. Its Shield-Captain carries a
Guardian Spear, so it has no Praesidium Shield (GW: "This model’s Pyrithite Spear and Praesidium Shield can be replaced with one of the
following: Castellan Axe; Guardian Spear"): built without that wargear ability; the test makes the same captain with New Recruit's "Paragon
Blade & Praesidium Shield", which has it (builder.js: a wargear ability only with its wargear).
custodes-guardians-of-the-throne.json is the same list in Guardians of the Throne, the Shield-Captain with Eagle's Eye at GW's W 8 and
InSv 4+: built with W 9 marked Eagle's Eye (its "+1 W" counted, the coordinator's decision of 8 Dec 2026, counted-marks.json), and so
with W 9 in the export; with W 10 or InSv 3+ refused, the unit named (the once-per-battle 3+ InSv is not counted). import-test also builds the
Solar Watch export in each other Adeptus Custodes detachment (Shadowkeepers under New Recruit's Shadow Keepers).
tyranids-synaptic-nexus.json (9 Dec 2026) is the owner's Basic Bitch export in Synaptic Nexus (Disruption), Von Ryan's Leapers out, the
Hive Tyrant with Synaptic Control (1965 pts): built; import-test also builds it in each other Tyranids detachment read without a list, its
enhancement out and one of the detachment's on a unit its words allow, and refuses it in Warrior Bioform Onslaught with the Tyranid Prime's
InSv 4+ (Leader-beasts' 5+ InSv is counted since 9 Dec 2026: an export printing 5+ builds, marked). chaos-daemons-daemonic-incursion.json is the owner's Tzeeeeentch export in Daemonic Incursion
(Disruption), its enhancements and the Daemon Prince of Chaos with wings (its printed profile carries Neverblade's) out, The Everstave on a
Lord of Change (1745 pts): built, and in Legion of Excess, Plague Legion and Lords of the Warp; in Shadow Legion with its three EPIC HERO
units refused (Thralls of the First Prince, restrictions.json), without them built (Leaping Shadows on the Lord of Change).
dark-angels-captain.json (8 Dec 2026) is the Gladius fixture's top level with a Captain (GW's default loadout, the Warlord), its Intercessor
Squad and a Thunderhawk Gunship (GW's default loadout), the selections from the catalogue's export-shaped roster
(verify/out/catalog/dark-angels.roster.json, `node verify/from-waha.js dark-angels`): refused, the Thunderhawk Gunship named (its page
equips it with no cluster bombs yet prints "This model’s Thunderhawk cluster bombs can be replaced with 1 hellstrike missile battery." and
the Thunderhawk Cluster Bombs ability: the export cannot say whether it has them); without the Thunderhawk, built, the Captain without the
Relic Shield ability ("This model has +1 W.") its default loadout does not carry, and with the Relic Shield choice, with it.
friend-solar-dreads-7dec.json (solar-dreads-7dec.json until 12 Dec 2026, renamed so that it cannot be taken for the owner’s Solar Dreads) is not made up: the owner's friend's New Recruit export of 7 Dec 2026 (Solar Dreads: Solar Watch, Lions of the
Emperor and Might of the Moritoi, Take and Hold), byte for byte as the owner sent it, refused while Solar Watch was not read: built, 2000 pts
at GW's costs, Trajann's Allarus with Castellan Axes and the other Allarus with Guardian Spears (each with the Vexilla), Memento Moritoi on a
Contemptor-Galatus and Augury Uplink on the Telemon.
dark-angels-deathwatch-support.json is a Dark Angels list in Deathwatch Support and Assault Brethren with a Deathwatch Terminator Squad and
a Corvus Blackstar (370 pts of DEATHWATCH units, within the detachment's 500): built, The Deathwing and The Ravenwing giving them DEATHWING
and RAVENWING; dark-angels-deathwatch.json is the same list in Wrath of the Rock, whose Restrictions forbid units of another Chapter:
refused, the detachment, GW's words and both units named, and by the army rule Space Marine Chapters, which Wrath of the Rock makes no
exception to (restrictions.json, below).
healybois-22nov.json is not made up: the owner's own Healybois export of 22 Nov 2026 (git e66098a verify/sources/nr-json/healybois.json,
byte for byte), kept after the list changed (26 Nov) for its Hive Tyrant with Parasitic Biomorphology, an enhancement no list of the
owner's holds now: built, its +1 S marked on the three melee weapons (verify/catalog-armies.js reads every enhancement of a read
detachment).

## ironbuilt/
norns-go-choo-choo-11dec.json (norns-go-choo-choo.json until 18 Dec 2026) is the owner's export of a new Tyranids list, Norns go Choo
Choo, from IRONBUILT (another list builder), byte for byte as sent on 11 Dec 2026 (its generatedAt 2026-12-11T14:24:10.976Z; sha256
639600db05cc0a695bff4611ff57e2970b80c5b0c38fa65e80ba1d16e42432ca).
It is a BattleScribe roster JSON like New Recruit's, with these differences builder.js reads: no entryId on most selections (each found by
its exact name, as a selection under an id no export has shown), Enhanced Senses and Synaptoprescience in a group "Upgrades" (an
enhancement by its name), no group on its wargear (the Hive Tyrant's stranglethorn cannon: the option that keeps GW's limits), "-" for a
weapon with no keywords, and the Venomthropes' profile named "Venomthrope" (the datasheet's one profile). Its roster is named "Untitled
List" and it records no attachment; its PDF printout (list.pdf, sha256 bce3760337a6973be1a8389d4df778abe5f2f40c16ed45e3551f9b13539635d2,
older wargear) shows Old One Eye attached to the Carnifexes ("Attached Unit A"). It was the source of the built-in list Norns go Choo Choo
from 11 to 18 Dec 2026, and is kept after the list changed for its Carnifexes with a Heavy venom cannon and its Venomthropes (no list holds them
since; their row, Foul Spores' summary and labels with it, is the unit database's, rows/ below): verify/import-test.js (section 6) builds
it as exported on data.js's own tables, its Venomthropes as on 11 Dec 2026.

norns-go-choo-choo.json is the owner's export of the same list, byte for byte as sent on 18 Dec 2026 (its generatedAt
2026-12-18T22:24:51.931Z; sha256 5355a574011934db5b3b40af372bc4c4398a92af3aab96b5874849743f170c5a): both Carnifexes with a Stranglethorn
cannon (190 pts), the Hive Tyrant (still the Warlord) with a Heavy venom cannon and the enhancement Monstrous Nemesis (230 pts), a second
Von Ryan's Leapers and no Venomthropes; 2000 pts. Its roster is again named "Untitled List" and records no attachment. Beside the 11 Dec
export's forms it holds Monstrous Nemesis in New Recruit's group "Enhancements" (by its entryId) and an "Enhancement: Monstrous Nemesis"
Abilities profile (IRONBUILT's words of it), read as none of GW's abilities as its "Upgrade: <name>" profile is (the enhancement's
ability is written from data.js, GW's words). It is the source of the built-in list Norns go Choo Choo (since 18 Dec 2026):
nr-json/norns-go-choo-choo.json is this export with the two things the owner gave beside the 11 Dec one, the list's name (its roster name
"Norns go Choo Choo") and Old One Eye leading the Carnifexes (an outgoing "Leading" association, as New Recruit's exports record one);
hand/norns-go-choo-choo.json its source line, "IRONBUILT, exported 18 Dec 2026 (JSON)".

builder.js and verify/from-json.js read IRONBUILT's core abilities, which it prints as Abilities profiles ("Deadly Demise
1", "Feel No Pain 5+", "Stealth"), as the units' rules (GW's order on the Rules line, as their rows have them), its "Invulnerable Save N+"
profile as the profile's InSv, its "Upgrade: <name>" and "Enhancement: <name>" profiles and "Modified characteristics" as none of GW's
abilities, a unit of one model it prints as a model of the unit's name ("Biovores") by its profile, and a profile to pick from (it marks
none) as GW's row has it; GW's 9 Dec 2026 weapon profiles (verify/sources/gw-dec9-datasheets.json) over the cached Wahapedia pages.
Enhanced Senses ("This unit has +1 BS.") is read (reader 1: effects.js skill; verify/agree.js holds BS as the ranged attacks' skill), so
the Carnifexes' BS 3+ is GW's 4+ with Enhanced Senses, marked (each export's "Modified characteristics: ... Ranged BS -1" on Old One Eye
and the Carnifexes is IRONBUILT's own note of it). A phone import of an IRONBUILT export says "IRONBUILT, imported <date>".
verify/import-test.js (section 6) builds both exports as exported ("Untitled List", no attachment) on data.js's own tables.

solar-dreads.json is the owner's export of an Adeptus Custodes list, Solar Dreads, from IRONBUILT, byte for byte as sent on 12 Dec 2026 (its
generatedAt 2026-12-12T08:33:53.178Z; sha256 a1502a28782d57f2592b4c8059ada10a2d4a9985937d4bb80fbe1224e89ddcc0); its PDF printout (sha256
193749f42c84cafc66506cece0f532de188b8aba890cb29d32ab0c4711c1f5ed) shows Trajann Valoris attached to the 270-pt Allarus Custodians ("Attached
Unit A"). It is the source of the built-in list Solar Dreads: nr-json/solar-dreads.json is this export with that one thing beside it, an
outgoing "Leading" association (its roster is already named "Solar Dreads"); hand/solar-dreads.json its source line, "IRONBUILT, exported 12
Dec 2026 (JSON)". Beyond Norns go Choo Choo's, it holds three things otherwise than New Recruit, which builder.js ibNormalize reads back into
New Recruit's form where exact (verify/from-json.js and verify/import-ids.js read the export through it too): a model named with its
wargear, "Allarus Custodian (Vexilla)" (the model, and the unit's Vexilla associated with it); the Telemon Heavy Dreadnought's default
choice exported as its weapons, Dual Caestus Fists and 2 Twin Neutronium Cascade Projectors (the choice "Dual Fists and 2 Projectors",
whose weapons, GW's WARGEAR OPTIONS words, the catalogue row's choices hold as kids); and weapon names spelt otherwise by case alone
("Balistus Grenade Launcher": New Recruit's "Balistus grenade launcher"). Its modified characteristics are read as their rules: Memento
Moritoi's +1 A, S and D on the Warblade, marked; Vexilla's +1 OC, not counted by the app (GW's OC with Vexilla's line under the profile).
It is not the friend's Solar Dreads (import-madeup/friend-solar-dreads-7dec.json and -8dec.json, test-only).

## import-friend/
A friend's New Recruit export (Murderband, World Eaters), as their phone imported it. The list was also built in from 24 Nov to 11 Dec 2026
(nr-json/murderband.json, the same file byte for byte; now fixtures/nr-json/murderband.json, the list removed with the owner's others). This
copy keeps the case of a phone import of an export that is not the owner's: verify/import-test.js (section 6) builds it as the phone does
and holds every value to GW's datasheet with the list's rules, and the one value New Recruit prints otherwise (Lord Invocatus's Bolt pistol
at BS 2+, GW's 4+; declared New Recruit's own in nr-values.json) to GW's, said in the list's note; and, with that declaration taken out,
the "‡" path: GW's value, the row marked (gwx) and the note.
A friend's four New Recruit exports of 21 Dec 2026, byte for byte, test-only (none a list of the app; verify/import-test.js section
7b-friend holds each to its result, decisions in verify/review/todo-import-friend.json): blade-of-the-triarchy.json (Necrons, sha256
2291c440354e541b647d70f6ed030e53e98ca6ecb9b1342a5c641d22fd05264e), the-exiled-legion.json (Chaos Daemons; not the owner's The Exiled Legion
of fixtures/nr-json; sha256 0e8f55e83968d1277371d3d8db4c976eb39f2dc9a491972fcca108a0d0208c9d), fellhammer-task-force.json (Chaos Space Marines;
sha256 ed4e036b238c8c23e58414fecbc185ad053995e0d07ecb56b93d7ecbb5f278ac; its model names are learned by verify/from-waha.js) and
templars-of-titan.json (Grey Knights, not in the app yet; sha256 da5b21d0ff9ed7201cd697369b56b3e6de490d4cf1e319ff71ba73dcc0a73a29).

## restrictions.json
A detachment's Restrictions: GW's words in its rule on which units (or detachments) an army in it may or may not include, each with the
machine check its words state (excluded units, a points cap, the Warlord, a minimum, enhancements, a tag). verify/build-index.js --write
puts them in data.js BUILD_INDEX restrictions and holds each to its detachment's rule text in data.js; builder.js refuses an import that
breaks one, naming the detachment, GW's words and the units (docs/catalog.md).
Keywords are matched exactly, read literally (the owner's decision of 9 Dec 2026, recorded on Shadow Legion's entry): Shadow Legion's
"you cannot include any DAEMON PRINCE, DAEMON PRINCE WITH WINGS or EPIC HERO units (excluding BE’LAKOR)" does not name the Chaos Daemons
Daemon Prince of Chaos (DAEMON PRINCE OF CHAOS, with or without wings), which is allowed (import-test section 7: the owner's The Exiled
Legion export in Shadow Legion, its EPIC HERO units, its enhancements, its Bloodletters and Bloodmaster out, built).
friend-solar-dreads-8dec.json (solar-dreads.json until 12 Dec 2026, renamed so that it cannot be taken for the owner’s Solar Dreads) is not made up: a friend's Adeptus Custodes export (Solar Dreads - 2000pts.json, 8 Dec 2026, byte for byte, sha256
c91ad6546002d993e596e08eca2c15cf4912af67cdca383a9668796c411691db): ANATHEMA PSYKANA units (a Prosecutor Squad, two Witchseeker Squads)
with Trajann Valoris the Warlord, which Anathema Psykana allows (import-test section 8; Solar Watch made Emperor's Chosen while it is not
read: built; a Witchseeker Squad the Warlord: refused).

Its armyRules: an army rule's limits on what an army includes (Space Marine Chapters, Anathema Psykana, Pact of Sorcery, Pact of Excess,
Pact of Blood), each with its check, the detachments whose words state otherwise and the Core Rules sentence it stands on, held to the
army rule's text in data.js the same way (docs/catalog.md, An army rule's limits). Its alliesRules: the numbers of the allies rules
data.js RULES holds (Daemonic Pact's points cap and BATTLELINE ratio, Assigned Agents' unit counts), their opening "every model" condition
quoted as unchecked (the owner's decision, "Check caps only").

## counted-marks.json
A characteristic an enhancement changes with no condition ("This model has +N **<characteristic>**."), which BOXES reads as a not-counted
stat line, counted on its bearer by a decision of the owner's that each entry names: verify/build-index.js --write puts it in data.js
BUILD_INDEX marks (an export printing the changed value is explained, the row marked with the enhancement) and counted (builder.js gives
the bearer GW's value with it, marked, where the export prints GW's value, as the Impulsor's Shield Dome's InSv), and holds each to its
enhancement's text and its not-counted stat line. Two entries: Eagle's Eye's +1 W (Guardians of the Throne, the coordinator's decision of
8 Dec 2026; its once-per-battle 3+ InSv is not counted) and Swollen with Power's +2 W (Lords of the Warp, 9 Dec 2026). Its rules: a
detachment rule's invulnerable save with no condition for the units its words name, counted the same way on a part with those keywords:
Leader-beasts' 5+ InSv (Warrior Bioform Onslaught, the coordinator's decision of 9 Dec 2026).

## catalog/
The faction catalogues (docs/catalog.md): the committed rows of every current datasheet of a catalogued faction. The gate step
catalog holds them to Wahapedia's faction page and datasheet pages.

## bsdata-extract.json (retired)
What verify/bsdata.js once read of BSData at commit b4dc3f4. No script reads it any more. It is kept until the owner decides to
delete it (verify/review/todo-nobs.json, extract).

## rows/
The unit database of each faction whose catalogue is not read (Tyranids, Adeptus Custodes, Chaos Daemons): every read DATASHEETS row,
its facts, summaries (sumAtk, sumDef, sumSt, sumFoe, sumOv with their fingerprints) and labels, as verify/tables.js --write wrote it; the
catalogue's columns are catalog/'s. The owner's ruling of 18 Dec 2026: "that should be in the unit database. In no scenario ever do inbuilt
lists impact that". verify/tables.js --write adds a row whenever a list holds it, refreshes it while one does, and never takes one out; a row
no list holds is DATASHEETS' from here (keptRows), read, never marked aiStatus not-read. A list never takes anything out of a row here either: a row a
list holds keeps every Rules line entry the database has (the list's unit, carrying other wargear, has its own line on its entry), and
--write refuses, and the gate fails, where a list would remove a Rules line entry, a weapon, an ability, or an ability's summary or label
(an ability's only where its GW text, its fingerprint, is unchanged), unless verify/sources/rows-removals.json ({ removals:[{ datasheet,
what, reason, evidence }] }, none yet) records it. The gate (verify/tables.js) fails where a held
row is missing or differs here, where a row here is marked not-read or lacks its summaries or labels in DATASHEETS, and where data.js
with every built-in list taken out would drop a read row (ledgerFixture). The first rows are those of the lists removed on 11 Dec 2026
(c8d8df2). Restored on 18 Dec 2026: tyranids/venomthropes as at 1877ad9 (Norns go Choo Choo dropped them that day), and
chaos-daemons/nurglings, the catalogue row with Mischief Makers' labels (Fight phase, either turn) and When targeted summary from the
Infernal Lance list's allied Nurglings (chaos-knights/nurglings at 14861bc; the list left on 12 Dec 2026), its text unchanged (fingerprint
b35db159); its enemy line (sumFoe) too (19 Dec 2026, once the line shows: AGREE a|w4du3m). Also restored on 19 Dec 2026: the Hive
Tyrant's Blast (its Stranglethorn cannon's, dropped on 18 Dec when the Norns go Choo Choo Hive Tyrant took a heavy venom cannon) and the
Contemptor-Achillus's Rapid Fire (its default Lastrum Storm Bolters', dropped on 18 Dec by the refresh from Solar Dreads).
