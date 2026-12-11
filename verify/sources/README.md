# Verification sources

Everything the app states as a fact is checked against these, mechanically, before a build.

## Committed here (the owner's packet)
| file | from | sha256 of the original PDF |
|---|---|---|
| nr/shooty.txt | Me shooty yer booty - New Recruit.pdf | 4c0e5befd172eeb489137b8e7efa4e4d3f5041a0111eacec7e7a5e0ed10e4781 |
| nr/princes.txt | Princes - New Recruit.pdf (exported 10/20/26) | 4eba3b82e8394b6399aab4f52181adea6f7ee65dd65822760337e09e8a82da01 |
| nr/standard.txt | Standard - New Recruit.pdf (exported 10/20/26) | 2d8e076d90a5b88ef273f8c3aa2f193558c06e6389c9543d675d68de177db682 |
| nr/pubstomper.txt | Pubstomper - New Recruit.pdf (exported 10/23/26) | bec846a15746097c173c294eecbbbd4ad98e0c4c2871b1b2b0aec3c3d1985894 |
| nr/nidzillas.txt | Nidzillas - New Recruit.pdf (exported 10/20/26) | ad75f4a9330b068a61ffbf91be435a4dfb147407644d4905a78d662f21096a90 |
| nr/6-bigs.txt | 6 bigs - New Recruit.pdf (exported 10/20/26) | f96e523666f068900c1f8325e1aabf6e98a4c16c0da338345f997e368566b77b |
| nr/4-megas-and-a-destrier.txt | 4 megas and a destrier - New Recruit.pdf (exported 10/20/26) | 1a924485e7e0448c6d299eb983a9d6ed0dfbbebdee695a119e374ca57b7a3cf3 |
| nr/super-terminators.txt | Super Terminators - New Recruit.pdf (exported 10/20/26) | 00f2317c6bef15df77ae952c90414ce0da1294a42efb347c89e6fff733666069 |
| nr/purge-goes-the-foe.txt | Purge goes the Foe - New Recruit.pdf (exported 10/20/26) | cdcdfe52576d558f460e7d9b6afe4076e0aa4f12e6dd6d84b53646217ff5f392 |
| nr/infernal-lance.txt | Infernal Lance - New Recruit.pdf (exported 10/22/26) | 1674d10be857de4ad27ca37f7a706182ac5da166681c4b308f83974391dc094b |
| nr/woof-woof.txt | Woof Woof - New Recruit.pdf (exported 10/22/26) | d424cd61be2205fb71c81cc635af499cc852f8dd99cb80f601967855b9761523 |
| nr/big-demons-baby.txt | Big demons baby - New Recruit.pdf (exported 10/23/26) | a0dffd221bf54165594c5642dd342da8031644838cbbedf143a32c57e5011ef2 |
| nr/mucho-mutantes.txt | Mucho Mutantes - New Recruit.pdf (exported 10/23/26) | d24a29b27d240ef8a7e9f9d03399289bae7b37d1df92a94f2ca8f9abb2247902 |
| nr/lite-knights.txt | Lite Knights - New Recruit.pdf (exported 10/23/26) | cc48888a846167645e774b925ad1133de5b3c10772c8d6e060db47952a3ac158 |
| nr/emperors-chosen.txt | Emperors Chosen - New Recruit.pdf (exported 10/24/26) | 1484cd1d0102c8ec965d7f96b2c872148727e8af8bfd1f1a8772e1e02e36ffd3 |
| nr/dread-host.txt | Dread Host - New Recruit.pdf (exported 10/24/26) | ba77ba13d81a3381a51c5bc59c821adf272d74bb95d424f04abb839c350ea08b |
| packet/core-stratagems.txt | Core_stratagemy.pdf | d62979edcfd0323c1d3382a6d238f0f87b312fb07f103125ecbccdb6bd96e5a8 |

Text made with `pdftotext -layout <pdf> <txt>` (poppler).

A list rebuilt from the owner’s newer New Recruit JSON export (`verify/from-json.js`) no longer has its PDF text here: `verify/nr.js` then
checks it against the export (`nr-json/<id>.json`), and git history keeps the old text. Defilers and friends: nr/defilers-and-friends.txt
(Defilers and friends - New Recruit.pdf, exported 10/22/26, sha256 fb7b785ca640f46895d0564984d92f0e2cad94d17d4461baea038e9ceb09106f) was
superseded by its JSON export of 25 Oct 2026 (Fulgrim in place of Lucius the Eternal) and removed. That export was in turn replaced
by the owner's newer one of 26 Oct 2026 (Defilers_and_friends_2.json: Lucius the Eternal, a Sorcerer, two Maulerfiends and a Chaos
Rhino in place of Fulgrim and one Daemon Prince); git history keeps the older one.

## Downloaded into verify/.cache (not committed), see verify/fetch.sh
- Games Workshop's official PDFs: Core Rules, Universal Rules Updates, Faction Packs, the Event Companion (base sizes)
- Wahapedia faction pages (the sha256 of each page's text is recorded in verify/provenance.json; a change means a rules update to review) and the datasheet pages of waha-datasheets.txt

- GW's rules site (https://40k-rules.warhammer-community.com/en, "Warhammer 40,000: Rules, Updates and Points", which replaced the
  Munitorum Field Manual on 9 Dec 2026): saved by hand from a real browser (the site refuses curl with a bot check) into
  verify/.cache/gw-site/<slug>.txt, each page listed with its URL, when it was saved and its sha256 in gw-site.json (below)

BSData (wh40k-11e) is not a source: the owner's decision of 22 Nov 2026. Nothing is fetched from it or from a copy of it.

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
The owner's New Recruit JSON exports, one per list, and one friend's (murderband.json, below). They are the only source of New Recruit's
ids: verify/import-ids.js writes data.js NR_IDS from them, and the in-app import looks a selection up by an id they have shown, else by its
exact New Recruit name.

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
solar-dreads-7dec.json is not made up: the owner's friend's New Recruit export of 7 Dec 2026 (Solar Dreads: Solar Watch, Lions of the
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
norns-go-choo-choo.json is the owner's export of a new Tyranids list, Norns go Choo Choo, from IRONBUILT (another list builder), byte
for byte as sent on 11 Dec 2026 (its generatedAt 2026-12-11T14:24:10.976Z; sha256 639600db05cc0a695bff4611ff57e2970b80c5b0c38fa65e80ba1d16e42432ca).
It is a BattleScribe roster JSON like New Recruit's, with these differences builder.js reads: no entryId on most selections (each found by
its exact name, as a selection under an id no export has shown), Enhanced Senses and Synaptoprescience in a group "Upgrades" (an
enhancement by its name), no group on its wargear (the Hive Tyrant's stranglethorn cannon: the option that keeps GW's limits), "-" for a
weapon with no keywords, and the Venomthropes' profile named "Venomthrope" (the datasheet's one profile). Its roster is named "Untitled
List" and it records no attachment; its PDF printout (list.pdf, sha256 bce3760337a6973be1a8389d4df778abe5f2f40c16ed45e3551f9b13539635d2,
older wargear) shows Old One Eye attached to the Carnifexes ("Attached Unit A"). It is not yet a list of the app's: builder.js refuses
it, the Carnifexes' four ranged weapons named, because it prints them at BS 3+ (GW's 4+ with Enhanced Senses' "+1 BS") and Enhanced
Senses is not read (no boxes; Carnifexes, Old One Eye, Venomthropes and Exocrine are catalogue rows not read). verify/import-test.js
(section 6) holds that refusal, as exported and with the PDF's name and attachment. Once Enhanced Senses is read, the list goes into
nr-json/ (with the name and the attachment the owner gave) by verify/from-json.js as the others.

## import-friend/
A friend's New Recruit export (Murderband, World Eaters), as their phone imported it. The list is also built in since 24 Nov 2026:
nr-json/murderband.json is the same file byte for byte, data.js ARMIES has the list (builder.js's entry, as for the owner's catalogued
lists; hand/murderband.json its source line), and verify/import-test.js (section 2) holds the import of it identical to that list. This
copy keeps the case of a phone import of an export that is not the owner's: verify/import-test.js (section 6) builds it as the phone does
and holds every value to GW's datasheet with the list's rules, and the one value New Recruit prints otherwise (Lord Invocatus's Bolt pistol
at BS 2+, GW's 4+; declared New Recruit's own in nr-values.json) to GW's, said in the list's note; and, with that declaration taken out,
the "‡" path: GW's value, the row marked (gwx) and the note.

## restrictions.json
A detachment's Restrictions: GW's words in its rule on which units (or detachments) an army in it may or may not include, each with the
machine check its words state (excluded units, a points cap, the Warlord, a minimum, enhancements, a tag). verify/build-index.js --write
puts them in data.js BUILD_INDEX restrictions and holds each to its detachment's rule text in data.js; builder.js refuses an import that
breaks one, naming the detachment, GW's words and the units (docs/catalog.md).
Keywords are matched exactly, read literally (the owner's decision of 9 Dec 2026, recorded on Shadow Legion's entry): Shadow Legion's
"you cannot include any DAEMON PRINCE, DAEMON PRINCE WITH WINGS or EPIC HERO units (excluding BE’LAKOR)" does not name the Chaos Daemons
Daemon Prince of Chaos (DAEMON PRINCE OF CHAOS, with or without wings), which is allowed (import-test section 7: the owner's The Exiled
Legion export in Shadow Legion, its EPIC HERO units, its enhancements, its Bloodletters and Bloodmaster out, built).
solar-dreads.json is not made up: a friend's Adeptus Custodes export (Solar Dreads - 2000pts.json, 8 Dec 2026, byte for byte, sha256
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
