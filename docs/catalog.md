# Faction catalogues: GW's datasheets straight into the tables

A list (`ARMIES`) names datasheets; a **faction catalogue** puts every current datasheet and detachment of a faction into the
tables, whether a list uses it or not, so the app (and the in-app import) can build any list of that faction from the data.

The sources are Games Workshop's documents and Wahapedia's pages (which count as GW), with New Recruit's names where an export of the
owner's has shown them. BSData is not a source (the owner's decision, 22 Nov 2026): nothing is fetched from it or from a copy of it.

## The files

```
verify/sources/catalog/<faction>.json   the catalogue rows (committed): one DATASHEETS row per current datasheet, the detachments
  ▼ verify/tables.js --write
data.js DATASHEETS                       every catalogue row (merged with the lists' rows, below); FACTIONS: its detachments
```

**World Eaters** (23 Nov 2026) is the first catalogue written by `verify/from-waha.js`: 30 datasheets (the six the faction page marks
Warhammer Legends left out: Chaos Thunderhawk, Hell Blade, Hell Talon, Greater Brass Scorpion, Kytan Ravager, Blood Slaughterer; and the
other factions' pages its index links, Karanak among them), the BLOOD LEGIONS units among them (`catalogFactions`: World Eaters, Blood
Legions; Pact of Blood makes them part of a World Eaters army), and 8 detachments (Boarding Actions has none of its own).

**Dark Angels** (3 Dec 2026), the second from `verify/from-waha.js` and read (`aiRead`): 95 datasheets of Wahapedia's Space Marines
page filtered to the Dark Angels Chapter (`waha`: space-marines/dark-angels; each datasheet page's Dark Angels variant, `wahaChapter`
DA), the ADEPTUS ASTARTES and DARK ANGELS ones (`catalogFactions`), the Deathwatch Kill Teams among them; the 28 the page marks
Warhammer Legends left out (the Dreadnought, Razorback, Predators, Vindicator, Whirlwind among them; a left-out name that is a keyword
of a current datasheet, DREADNOUGHT, stays the keyword's); 19 detachments (the codex's, Deathwatch Support, Wrath of the Rock, Inner
Circle Task Force). Wahapedia's new-codex pages print no name keyword: a datasheet a list has takes New Recruit's (its export's
category), the others the keywords GW's words name them by (below); one no GW words name has none, declared in
verify/deviations-keywords.json (a head match the page prints). The built-in list The Risen was built from it (builder.js) until the owner's lists but Healybois and Norns go Choo Choo left the app (11 Dec 2026).
Its name keywords (`nameKeywordsFromLinks`): Wahapedia's new-codex pages leave them out of KEYWORDS, so each row gets the keywords GW's
words name it by, a matched-play rule's (not Boarding Actions') or a LEADER / SUPPORT section's bold keyword Wahapedia links to its page ("APOTHECARY BIOLOGIS model
only.": verify/waha-catalog.js linkKeywords; verify/keywords.js holds each row to them), and verify/reach.js (step catalog) checks that
every keyword the faction's rules, enhancements and stratagems name reaches a datasheet, or is listed with its reason
(`keywordsNotReached`).

**Imperial Knights** (13 Dec 2026), from `verify/from-waha.js` at the 9 Dec 2026 text: 22 datasheets (the Skitarii and Tech-priests the
faction page lists under the Adeptus Mechanicus' book left out: Questor Forgepact's Mechanicus Allies; Sir Hekhtur a model of the Canis
Rex unit, as GW prices it, the hand file's `modelsOf`) and 8 detachments, all read (`aiRead`): Freeblade Company's gists and summaries,
approved before the 11 Dec wipe, restored; the other seven's, and the rows' summaries, in the hand file's `ai`. Questor Forgepact's
Mechanicus Allies was refused, naming the rule, until Adeptus Mechanicus had a catalogue; since 20 Dec 2026 its units are built (below).

**Chaos Knights** (13 Dec 2026), from `verify/from-waha.js` at the 9 Dec 2026 text: 20 datasheets (the cultists and traitor units the
faction page lists under the Chaos Space Marines' book left out: Iconoclast Fiefdom's Wretched Thralls, refused naming the rule until Chaos
Space Marines has a catalogue) and 8 detachments, all read (`aiRead`): Infernal Lance, Houndpack Lance and Hunting Warpack, approved before
the 11 Dec wipe, restored; the other five's gists and summaries, and the rows', in the hand file's `ai`. Houndpack Lance's three CHARACTER
War Dogs are the units New Recruit marks "Houndpack Lance Character" (builder.js `selectChar`). A Legiones Daemonica unit by Daemonic Pact
is refused, said so: the app has those datasheets but does not build an allied unit into a list yet.

**Thousand Sons** (13 Dec 2026), from `verify/from-waha.js` at the 9 Dec 2026 text: 34 datasheets (the six SCINTILLATING LEGIONS
datasheets the faction page lists, which GW prices on its Thousand Sons page, included: `catalogFactions`; Legends left out) and 9
detachments, all read (`aiRead`): Grand Coven, Ritual of Regeneration and Warpmeld Pact, approved before the 11 Dec wipe, restored; the
other six's gists and summaries, and the rows', in the hand file's `ai`. New Recruit's model names ("Rubric Marine w/ soulreaper cannon")
are learned from the faction's fixture exports too. Pact of Sorcery refuses a SCINTILLATING LEGIONS unit but in Changehost of Deceit.

**Chaos Space Marines** (14 Dec 2026), from `verify/from-waha.js` at the 9 Dec 2026 text: 54 datasheets (Legends and the other
factions' books' datasheets the faction page lists, Khorne Berzerkers, Plague Marines, Rubric Marines and Noise Marines, left out) and 17
detachments, all read (`aiRead`): Cult of the Arkifane and Devotees of Destruction, approved before the 11 Dec wipe, restored; the other
fifteen's gists and summaries, and the rows', in the hand file's `ai`. The Faction Pack's datasheets (Huron Blackheart's and the Red
Corsairs Reave-Captain's LEADER boxes) and its words where they differ from Wahapedia's (Raid Leader, Sorrowscent Vulture, Pact of
Cursed Pinions) are followed, each declared; its "Scrambled Coordinates Stratagem, Effect Section" is read as GW's rules site's When
Section. New Recruit's "<model> w/ <wargear>" names whose model ends GW's line ("Cultist w/ …" of GW's Chaos Cultists) are learned from the
fixture export, and from a friend's export (verify/sources/import-friend/fellhammer-task-force.json, 21 Dec 2026: "Chosen w/ boltgun",
"Biker w/ meltagun", and the Chaos Terminator Squad's "Heavy weapon", "Paired accursed weapons", "Power fist and combi-bolter", declared in
deviations-catalog as the World Eaters Chaos Terminators' are); the Chosen's "1 model equipped with a boltgun can have its accursed weapon
replaced with 1 power fist. That model’s boltgun cannot be replaced." (need, keep) and the Chaos Bikers' "Up to 2 Chaos Bikers can each have
their combi-bolter replaced with 1 combi-weapon, or can be equipped with one of the following:" (a swap and an addition sharing the two, pool,
one of them a model, or) are read (verify/waha-loadout.js); the Raptors' and Red Corsairs Raiders' sentences stay unread. The Heretic
Astartes Daemon Prince's "Mark of Nurgle" (group "Mark of Chaos") whose god is the one the export notes for its Daemonic Allegiance (its
category) notes that Allegiance, not a Mark of Chaos (builder.js `algNote`). Pactbound Zealots' Marks of Chaos (14 Dec 2026): the mark an export notes for a unit (a selection named KHORNE, TZEENTCH,
NURGLE, SLAANESH or CHAOS UNDIVIDED, or "Mark of …", in a group of marks: builder.js `markSels`) is its keyword; a unit with none, a KHORNE
PSYKER and a leader whose mark is not its bodyguard's are refused, GW's words quoted (restrictions.json mark, markNot, markAttached); the
TRANSPORT bullet is a rule of play the app shows and does not check. Murdertalon Raiders' "CHAOS LORD WITH JUMP PACK model only." is the Chaos
Lord with Jump Pack datasheet by the owner's ruling (`nameMeans`). A leader joins a bodyguard by the bodyguard's ATTACHED UNIT ability too
(Nemesis Claw). A unit the army rule Cult of the Dark Gods lets in is refused naming that rule (FACTIONS `letIn`), and in Renegade Warband quoting its "you cannot use the Cults of the Dark Gods
rule."; the Heretic Astartes Daemon Prince's Daemonic Allegiance god is read from the export (an Allegiance-group selection or the god
category: builder.js `allegianceSels`), and a prince with none is refused quoting "you must select one of the keywords below"; its god's characteristic modifier ("Khorne: Add 2 to the
Strength characteristic of this model's hellforged weapons.", builder.js `allegianceMod`) marks the export's value "from Daemonic Allegiance",
and a value the export leaves at GW's is refused, quoting the line. A datasheet that is one god's already (Khorne Soul Grinder by its keywords,
Tzeentch Soul Grinder by its name: GW's KEYWORDS line has no TZEENTCH) noting another god is refused, quoting its god's line; a mark noted outside Pactbound Zealots, on an EPIC HERO or on a unit with a mark of its own is refused. MURDERTALON RAIDERS and NIGHTMARE HUNT share the
NIGHTMARE tag.

**Emperor's Children** (20 Dec 2026), from `verify/from-waha.js` at the 9 Dec 2026 text: 23 datasheets (the five LEGIONS OF EXCESS
datasheets the faction page lists, which GW prices on its Emperor's Children page, included: `catalogFactions`; the other factions' pages its
Boarding Actions index links left out) and 10 detachments, all read (`aiRead`): Coterie of the Conceited, approved before the 11 Dec wipe,
restored from git with the army rules; the other nine's gists and summaries, and the rows', in the hand file's `ai` (the summaries approved
before the wipe reused word for word where GW's words are the same). The Faction Pack over Wahapedia, declared in the hand file: Frantic
Focus's HOST tag sentence (a `tag` restriction), Exalted Patron with no "LEADER: FLAWLESS BLADES" (the owner's ruling on Sorrowscent Vulture,
result-csm-2), two full stops, GW's stratagem name On to the Next (Wahapedia's "Onto the Next"); Court of the Phoenician's pack pages (the
codex's two-column layout) compared with Wahapedia's by hand (verify/deviations-texts.json). Pact of Excess refuses a LEGIONS OF EXCESS unit
(Core Rules 25.04) but in Carnival of Excess, whose Legions of Excess paragraph caps them (500 / 1000 / 1500 pts) and keeps their models from
being the Warlord (restrictions.json). The units are all SLAANESH by their datasheets: no Marks of Chaos, and no allies rule (Daemonic Pact
is for CHAOS KNIGHTS and HERETIC ASTARTES armies). New Recruit's weapon names are learned from the fixture export too where GW's differ only
in number ("Magma cutter" of GW's "Magma cutters", the Maulerfiend), and two WARGEAR OPTIONS forms are read ("Up to 3 models can each have
their … replaced with …", "Up to 2 Noise Marines can each replace their … with …"). The Chaos Space Marines' Cult of the Dark Gods now
names the Emperor's Children's Noise Marines datasheet when it refuses one.

**Necrons** (20 Dec 2026), from `verify/from-waha.js` at the 9 Dec 2026 text: 52 datasheets (the Seraptek Heavy Construct, Forge World's,
which GW prices on its Necrons page, included; the twelve the faction page marks Warhammer Legends left out, the one-word "Lord" among them, which
the gate's filter holds as that datasheet only where the word stands alone, never inside "Skorpekh Lord" or "Lord of the Storm") and 12 detachments,
all read (`aiRead`): Obeisance Phalanx and The Phaeron's Armoury, approved before ee70581, restored with the army rules; the other ten's gists and
summaries, and the rows', in the hand file's `ai` (the summaries approved before the wipe reused word for word where GW's words are the same). The
built-in list U w0t m8? is built by builder.js from the owner's New Recruit export of 28 Oct 2026. The Faction Pack over Wahapedia, declared in the
hand file: the Silent King's Relentless March without "(excluding MONSTER units)" (the pack's "Change to:"), Murdermind with no SUPPORT line (the
owner's Sorrowscent Vulture / Exalted Patron ruling), Reletavistic Tether without "(instead of more than 8")", Untapped Power's "Techno-sorcerous",
Hyperphasing's battle-size table, Enlivened Sentinels' full stop; the Plasmancer's Living Lightning, which the two-column Rules Updates page ran into
the next entry, read by hand. Pantheon of Woe's Necrodermal Binding Abilities are its enhancements (GW's points page), read as such by verify/from-json.js
and verify/texts.js; its RESTRICTIONS (every NECRONS MONSTER unit has its binding, the C’tan Shards being EPIC HEROES) refuse, quoted, as a restriction
the app cannot check, a list with a NECRONS MONSTER unit (restrictions.json `unchecked` with `if`); a list with none is built. The DYNASTY and HYPERCRYPT tags: Hand of the Dynasty's and The Phaeron's Armoury's
sentences, Awakened Dynasty's and Hypercrypt Legion's GW's points page ("UNIQUE: …"). Two WARGEAR OPTIONS forms are read ("For every 3 models in
this unit, this unit can have 1 Plasmacyte.", "If this model is not equipped with a tachyon arrow, it can be equipped with 1 resurrection orb."), and
the Tesseract Vault's C’tan Powers weapons, which its Powers of the C’tan ability equips, are part of its default (`always`, New Recruit's names
"Cosmic fire", "Time's arrow", "Antimatter meteor" learned from the export's "C'tan Powers" profiles). The Canoptek datasheets' BEASTS (GW's
KEYWORDS line) is kept; a rule's "BEASTS" still reads as BEAST (verify/derive.js tokens).

**Adeptus Mechanicus** (20 Dec 2026), from `verify/from-waha.js` at the 9 Dec 2026 text: 34 datasheets (the four the faction page marks Warhammer
Legends left out: Terrax-pattern Termite, X-101, Secutarii Hoplites, Secutarii Peltasts; and the Imperial Knights pages' Tech-priest Dominus and
Manipulus, the faction's own pages' kept) and 10 detachments, all read (`aiRead`): Cohort Cybernetica and Eradication Cohort, approved before
ee70581, restored with the army rules (Doctrina Imperatives, Strategic Commander); the other eight's gists and summaries, and the rows', in the
hand file's `ai` (the summaries approved before the wipe reused word for word where GW's words are the same: Mechanicus Bodyguard, Enginseer,
Omnissiah’s Blessing, Vengeance for the Omnissiah, Robotic Bodyguard, Repulsor Grid, Emanatus Force Field, Blistering Salvoes, Battle Protocols).
Purge goes the Foe, the owner's export of 11 Dec, is no built-in list: 2145 pts at GW's points of 9 Dec, over its Strike Force's 2000 (the owner's
clean wipe of invalid lists); it is held as a fixture (import-test 7b'''''''). The Faction Pack over Wahapedia, declared in the hand file: Rad-Zone
Corps' Unit Taking Cover, Explorator Dispensation's and Voltagheist Reliquary's full stops, Haloscreed Battle Clade's battle-size table, Sanctified
Ordnance's "Range" and Aggressive Impulse's EFFECT (the pack's own page, "is still eligible to declare a charge this turn", over Wahapedia's text
with GW's Core and Key Universal Rules Updates written in); Haloscreed Battle Clade's two-line title and Lords of the Forge's TL-4Ø9 profile table,
which verify/texts.js cannot read on the pack's pages, compared by hand (verify/deviations-texts.json); Thulia Ghuld's Icon of War FAQ as a quoted
note. The DATA-PSALM tag: Luminen Auto-choir's sentence, Data-Psalm Conclave's GW points page ("UNIQUE: DATA-PSALM"). Readers: Belisarius Cawl's
CANTICLES OF THE OMNISSIAH box, whose parts have lines of their own, read as three abilities (verify/gw-order.js, as Angron's WRATHFUL PRESENCE);
WARGEAR OPTIONS forms "The X model is equipped with", a one-letter misprint of a line's model ("Hastarii Fusiller"), "1 X model can have its …
replaced", "The Sicarian Ruststalker Princeps’ …", "The X can be equipped with 1 Y" and "1 Skitarii Ranger equipped with a galvanic rifle can be
equipped with one of the following" with its footnote "* That model’s galvanic rifle cannot be replaced." (need); effects-extract (Adeptus
Mechanicus boxes only): Strafing Run's "(excluding units that can FLY)", Monocular Targeting Helms' "against a MONSTER or VEHICLE unit", Baleful
Halo's "each time an attack targets one of those units from your army" (a defence), Searing Conflagration's "such an attack targets such a unit";
lines LS holds a Toughness change as a defence box. Programmed Withdrawal's TARGET (two alternatives) is read by verify/evidence.js where every
datasheet of the first is one of the second, its needs written in the hand file.

**Questor Forgepact's Mechanicus Allies** (Imperial Knights, 20 Dec 2026): "You can include **TECH-PRIEST DOMINUS**/**TECH-PRIEST MANIPULUS**/
**MARSHAL**/**RANGERS**/**VANGUARD** units in your army (see Codex: Adeptus Mechanicus). The combined points value of such units cannot exceed 500
points." Such a unit is built into the list from the Adeptus Mechanicus catalogue (builder.js: the rule's own name before "You can include", the
datasheet a known export has shown under its id or the one of exactly its name, its keywords every keyword of one of the bold names: TECH-PRIEST
and DOMINUS); the cap counts units of any one name (restrictions.json `anyOf`, each name one bold run of the words by itself, verify/build-index.js
`isRun` with fixed cases). A unit the rule does not name (a Tech-Priest Enginseer) is not recognized, and Iconoclast Fiefdom's keyword form ("- You
can include **DAMNED** units") stays refused as before. The detachment's two ADEPTUS MECHANICUS stratagems' needs and its two auras' reach are
`Faction: Adeptus Mechanicus` (verify/derive.js, effects-migrate), the keyword the catalogue's rows carry.

**Orks** (21 Dec 2026), from `verify/from-waha.js` at the 9 Dec 2026 text: 55 datasheets (the Gargantuan Squiggoth, Forge World's, which GW
prices on its Orks page, included; the twelve the faction page marks Warhammer Legends left out) and 15 detachments, all read (`aiRead`): Brute
Bosses, Bully Boyz, Dread Mob, Runt Swarm, Shoota Boyz and Wreckas, approved before ee70581, restored with the army rules (Waaagh!, War Cry, Da
Boss; Unstable Energies and Special Move Types added from Wahapedia's army rules, as the Dark Angels' Librarius and Special Move Types; the Pulse
Jet Move and [SUPA-HAZARDOUS] glossary entries restored); the other nine's gists and summaries, and the rows', in the hand file's `ai` (the
summaries approved before the wipe reused word for word where GW's words are the same). GW publishes no Orks Faction Pack: its rules site's Orks
Faction Updates v1.7 (9 Dec 2026) is GW's newest Orks text, its two errata (Grot Shields, Grab It) already in Wahapedia's words. No built-in
list: Me shooty yer' booty and Simple but effective (2070 and 2030 pts at GW's points, the owner's clean wipe) stay fixtures, recognised in full
(import-test 7b''). Name keywords from GW's bold words Wahapedia links to a page (`nameKeywordsFromLinks`, as the Dark Angels): BOYZ, NOBZ,
MEK GUNZ and the like; the nineteen rows none names have none, declared (verify/deviations-keywords.json; DEFF DREAD, which Crazed Rampage names,
in `keywordsNotReached`). Wahapedia's Madcap Meks prints its one stratagem, Vindictive Artillerists, between its rule's D6 table and its
Enhancements with no Stratagems heading: read as a stratagem (verify/from-json.js, verify/texts.js); the table is the rule's `table` (hand file,
as Dread Mob's). Green Tide's Ferocious Show Off takes GW's points-page name; Mob-handed Brutality's and Skyborne Loons' needs are both their
bullets' units (hand file). Three WARGEAR OPTIONS forms are read (verify/waha-loadout.js: "1 Kommando model can be equipped with 1 Burna.", "Up
to 2 Kommando models can each be equipped with 1 Kustom Shoota.", "1 Tankbusta model can be equipped with one of the following:"); the other
catalogues' rows are unchanged. An enhancement whose words open "LEADER: <units>" (Kill Kommanda, Kaptin's Hat, as GW's points page prints
them) lets its bearer lead those units too (builder.js). New Recruit's names from the fixture exports: Deffkopta and Killa Kan (GW's UNIT
COMPOSITION's own model names, not the profile's), Twin Killsaw (New Recruit's profile name less its "(Displays of Savagery)"), and the Flash Gitz'
one unit profile for GW's Kaptin and Flash Git profiles of the same characteristics (builder.js). Reader 1 (verify/effects-extract.js, Orks
boxes only): Squig Barrage's and Madcap Artillery's enemy states a defence (foe); Unpredictable Genius's "The target unit has …" the enemy's, not
this unit's; Blitzboss's 5+ InSv its TRANSPORT's, not counted on the bearer; Temperamental Shokka's roll results each a box of its own ("On a
2-5", "On a 6"); Proper Killy the bearer's own; Pulsa Rokkit's MONSTER/VEHICLE target and Burna Bomb's exclusion; Bust 'Em's busted unit
every attack that turn; Adrenaline Junkies' advance/fall-back move; Powers of da Waaagh!'s [PSYCHIC] attacks; "for every 5 models",
"for each model embarked", Beastscent's disembarking unit and Super Runts' Scavenged Shivs (the unit Zodgrod leads) not counted; Mow 'Em Down's
"(e.g. [CLEAVE 1] becomes [CLEAVE 2])" no effect.

**Grey Knights** (21 Dec 2026), from `verify/from-waha.js` at the 9 Dec 2026 text: 26 datasheets (the Grey Knights Thunderhawk Gunship, Forge
World's, which GW's Faction Pack 1.3 prints and Wahapedia prices, included; the five the faction page marks Warhammer Legends left out:
Brother-Captain Stern, Kaldor Draigo, Grey Knights Relic Razorback, Grey Knights Dreadnought, Servitors; and the four Daemon Primarchs its index
links to other factions' pages) and 9 detachments, all read (`aiRead`): no detachment of it was in data.js before, so every gist and summary,
and the rows', is in the hand file's `ai`. FACTIONS grey-knights is written by hand (no earlier one to restore): Gate of Infinity (Wahapedia's
words, its last paragraph GW's Rules Update, its battle-size table one row to a line as the Necrons' Hyperphasing, declared in
verify/deviations-texts.json with the update's "…, Last Paragraph" that verify/texts.js does not read) and Strategic Commander; `allies`:
Assigned Agents, as the Imperial Knights' (an Imperial Agents unit is refused naming it: the app has no Imperial Agents datasheets);
verify/catalog-write.js writes the detachments of a faction that has none of its own. GW's newest Grey Knights text is the Faction Pack 1.3 (9 Dec
2026; GW's rules site has no Grey Knights page in the cache), whose Rules Updates Wahapedia already prints (the T, S and AP changes, Strategic
Commander and Tactical Leader, Guardians of the Machine, Sanctuary, the Stormraven's M and keywords, the Stormtalon's and Stormhawk's, FRAME,
the four "Change 9" to 8"" and "Change to:" detachment updates; its "Inceptor Squad" in the T5 and Storm Bolter rows is Wahapedia's Interceptor
Squad). The hand file: Sanctuary's minus ("‑1", Wahapedia's U+2010 hyphen, which no reader reads as a number), Psychic Celerity's full stop,
The Sixty-sixth Seal's New Recruit name ("Sixty-sixth Seal", `nr`). The pack's own Grey Knights Thunderhawk Gunship page over Wahapedia's (as Aggressive
Impulse): Aerial Assault's "that unit is still eligible to declare a charge this turn." and its KEYWORDS without Wahapedia's FRAME; verify/texts.js
finds a pack datasheet under a contents heading that names none ("Imperial Armour Datasheets 7") and fails one it cannot reach. That check reached the Knights'
Cerastus Knight Lancer: its Shock Charge keeps the pack's name literally, "the Tank Shock Stratagem", with a note quoting GW's rules site's update
log first ("The Tank Shock Stratagem is the same as the Crushing Impact stratagem.") and Wahapedia's "the Crushing Impact Stratagem"; still not
counted (the coordinator's ruling of 22 Dec 2026; the owner may rule Crushing Impact). Points are Wahapedia's (GW's codex costs as it transcribes them). Four
WARGEAR OPTIONS forms are read (verify/waha-loadout.js): the Nemesis Dreadknights' "This model can be equipped with up to two of the following,
but cannot take duplicates:" (each an addition, one each, two in all: pool), the Paladin and Purifier Squads' "For every 5 models in this unit,
up to 2 Paladins can each have their …", "1 Terminator can have its storm bolter replaced with 1 Apothecary’s narthecium.", and the Terminators'
and Paladins' starred alternative "1 storm bolter and 1 Ancient’s banner*" under "* That model’s storm bolter cannot be replaced." (a swap of its
own that keeps the storm bolter, sharing the sentence's one with the others: keep, pool); the other catalogues' rows are unchanged. New
Recruit's names from a friend's export (verify/sources/import-friend/templars-of-titan.json, 21 Dec 2026): the Terminators' and Paladins' "…
with Ancient's Banner", "… with Heavy Weapon", "… with Narthecium", "Purgator w/ incinerator", "Purifier w/ incinerator" (declared in
verify/deviations-catalog.json as the Chaos Terminators' are), and the Purgation Squad's "Justicar" for GW's "1 Purgator Justicar" (a name that
ends exactly one line's model, verify/from-waha.js lineOfShown). builder.js reads Ancient's Banner's "Add 1 to the Objective Control
characteristic of models in the bearer’s unit." as Vexilla's +1 OC and Daemonic Icon's Ld are read: the export's OC is GW's with it, GW's value
kept, its line under the profile. No built-in list. The friend's Templars of Titan (Argent Assault and Banishers, 2000 pts at GW's points) is
legal and built once Castellan Crowe's Champion of the Order of Purifiers is agreed (the export's Purifying Flame A 4 and 2); reader 2
(22 Dec 2026) does not read a weapon named by its name, so it is refused at that value alone, the ability named and GW's words quoted
(builder.js: the one unconfirmed reading that gives the export's value; import-test 7b-friend); its Librarian's and Chaplain's Storm bolter BS 3+ is New Recruit's (GW's 2+,
verify/sources/nr-values.json).
**Ultramarines** (21 Dec 2026), from `verify/from-waha.js` as the Dark Angels (Wahapedia's Space Marines page filtered to the Ultramarines,
`waha` space-marines/ultramarines, each datasheet page's Ultramarines variant, `wahaChapter` UL; the ADEPTUS ASTARTES and ULTRAMARINES rows,
`catalogFactions`): 88 datasheets (the Space Marines codex's, the eight Ultramarines ones, the Deathwatch's that Deathwatch Support lets in, Forge
World's Thunderhawk Gunship and Astraeus; the 28 the page marks Warhammer Legends left out) and 17 detachments (the codex's fifteen, Blade of
Ultramar, Deathwatch Support), all read (`aiRead`). Its datasheet pages were fetched on 21 Dec 2026, when Wahapedia had GW's Space Marines Faction
Updates v1.7 of 9 Dec 2026 written in but for two errata, which verify/sources/gw-dec9-datasheets.json applies (the Chaplain on Bike's Twin Bolt Rifle
[ASSAULT], the Talonstrike Kill Team's composition, as the Dark Angels'); GW's Printed Product Updates 1.1 (14 Oct 2026) is in Wahapedia's words.
The Dark Angels' work is reused, not written again: a summary or gist the Dark Angels' catalogue has for the same GW words is copied word for word
into the hand file (its fingerprint and its approval are the words', so both carry over), BOXES are keyed by a rule's name and words (the Dark
Angels' boxes are the Ultramarines' too), and the Dark Angels' base, composition and keyword declarations are repeated for the same rows; the
Ultramarines' own summaries are the removed Nerf when list's where GW's words are the same, else written for it (verify/review/todo-ultramarines.json).
A stratagem id the Dark Angels' detachment of the same name already has takes the faction after it (`armour-of-contempt-gladius-task-force-ultramarines`;
verify/from-waha.js, verify/tables.js stratIds). Blade of Ultramar's Restrictions are an `exclude` entry, as Wrath of the Rock's, Deathwatch Support's units excepted (below); Deathwatch Support and
Space Marine Chapters as the Dark Angels'. The Victrix Honour Guard's page has no WARGEAR OPTIONS of its own: the "WARGEAR OPTIONS / per Banner of
Macragge / 15" lines of its costs are a cost, not an option (verify/waha-catalog.js). New Recruit's names (the owner's rule) where GW's datasheet
names a weapon or profile otherwise with the same values: learned from the Nerf when fixture export ("The Emperor's Sword", "Force weapon [Psychic]",
the Gauntlets of Ultramar's "(Overhead Smash)", the Bladeguard's "Master-crafted power weapon", the HUNTER profiles, "Heavy intercessor Squad") and
the Dark Angels' rows of the same datasheets, the hand file's `nrNames` (verify/from-waha.js: the row's values stay GW's). Nerf when (2140 pts at GW's
points) stays a fixture, recognised in full and refused naming Deathwatch Support's words (import-test 7b'''''''''). The four Space Marines v1.7
errata Wahapedia's 13 Dec pages lacked are applied to the Dark Angels' rows too (verify/sources/gw-dec9-datasheets.json).

**Three catalogues were built before 22 Nov 2026** (Adeptus Custodes, Tyranids, Chaos Daemons), by the retired
`verify/from-bsdata.js`, from New Recruit's data with GW over it. Their committed rows are now the source of record: the file's
`origin` says so, they are not rebuilt, and the gate step `catalog` holds every row to GW's pages (below).

**A new faction's catalogue** is written by `verify/from-waha.js <faction> --write` from Wahapedia's pages alone:
- which datasheets: the faction page's datasheet index (`verify/waha-catalog.js` `index`), without those Wahapedia marks Warhammer
  Legends or with another faction's book;
- each row: the datasheet page's profiles, weapons, abilities, CORE ABILITIES and ARMY RULES, KEYWORDS (`verify/gw-order.js`), its
  costs (`verify/catalog.js` `gwCosts`), its models (UNIT COMPOSITION) and wargear choices (WARGEAR OPTIONS), read as a list's export
  is read (`verify/from-json.js --emit`), GW's Faction Pack updates over it;
- names: New Recruit's where a list of the faction already has the datasheet (its DATASHEETS row's unit, model and weapon names), else
  GW's as the page prints them. An import then finds a datasheet by an id a known export has shown, else by its exact name;
- its models and wargear (`verify/waha-loadout.js`): `composition` (GW's lines; a line New Recruit's exports hold as several model
  entries, "Khorne Berzerker w/ eviscerator and plasma pistol", a group of them with GW's numbers), `options` (every item GW names, the
  names builder.js recognises) and `loadout` (each line's default weapons, and the swaps and additions of WARGEAR OPTIONS with their limits:
  each model, n per unit, n for every N models; a footnote's caps and exclusions), which builder.js holds an export to (legalLoadout);
- a WARGEAR OPTIONS sentence the reader cannot express is recorded as unread, and builder.js refuses a loadout that needs it, with
  the unit named (none on the four catalogues now: the Helbrute's "For each Helbrute fist this model is equipped with, it can be
  equipped with one of the following" is read as an addition per item, `per`, verify/waha-loadout.js); a refused loadout says why: an
  item no option gives, more of a per-item addition than the model has of the item, else no mix of its options;
- a wargear ability (an ability GW's datasheet names after a piece of its wargear, alone or in a bundle New Recruit names as one choice:
  the Shield-Captain's Praesidium Shield of "Paragon Blade & Praesidium Shield", the Dark Angels Captain's Relic Shield) is given only to a
  part whose export names that item, or whose loadout gives it with no option taking it away (Azrael's The Lion Helm); where an option
  could take it away and the export does not say (the Thunderhawk Gunship's cluster bombs, which its page's loadout lacks but its WARGEAR
  OPTIONS replace), builder.js refuses the unit, naming it and the ability (8 Dec 2026, review result-solar-watch.json), in every catalogue;
- GW's Faction Pack over Wahapedia: its Rules Updates on the datasheets and on the detachments the catalogue adds; a detachment GW's
  documents name otherwise than Wahapedia's heading takes GW's name, Wahapedia's kept as its `waha` (Possessed Slaughterbound, World
  Eaters Faction Pack 1.3, for Wahapedia's Possessed Slaughterband); the hand file `verify/sources/hand/catalog-<faction>.json` for what
  the pack prints otherwise than Wahapedia (detachmentNames, detachmentTexts, texts, rows), each with its reason;
- detachments: the faction page's headings, each with its Detachment Points, Force Dispositions, rule, enhancements and stratagems.

**Merging with the lists.** `verify/tables.js --write` builds DATASHEETS from the lists, as before, then adds every catalogue
row (`catalogRows()`):
- a row no list has is the unit database's when it has one (`verify/sources/rows/<faction>.json`, `keptRows()`: every read row, written
  there by `--write` whenever a list holds it and never taken out, the owner's ruling of 18 Dec 2026 that lists never add or remove
  anything of a datasheet's row), read as a list's row; a row a list holds keeps every Rules line entry the database has (a unit carrying other
  wargear has its own line on its entry), and --write and the gate refuse a list change that would take anything out of a row there (a
  Rules line entry, a weapon, a weapon's keyword or a characteristic of its profile, an ability, its summaries and labels:
  `ledgerLosses`) or add a weapon its datasheet has not (a list's weapon of another name than GW's: `ledgerAdds`, the unit and the weapon
  named); else the catalogue's, marked `aiStatus:'not-read'`, unless its catalogue is read
  (`aiRead`, below);
- a row a list has keeps every fact its lists decide (signed off), and gets from the catalogue only what it lacks: a fact no list
  shows as the datasheet's, the weapons and abilities no list took (after its own rows), and the catalogue's columns;
- `points`, `composition`, `options` and `aiStatus` stay on DATASHEETS (the resolver does not copy them onto a list's units).

## What is left out

**The standing rule (the owner's, for every faction):** "I only care about units that are playable in official 2000 point
competitive Warhammer 40k." No Legends, no Crusade-only content, no Crucible characters, nothing only another game mode has
(Boarding Actions). None is ever offered, as a datasheet, an option inside one or a detachment.

| kind | detected by |
|---|---|
| legends | Wahapedia's index marks the datasheet "(Warhammer Legends)" |
| another faction's | the index marks it with another faction's book (the Heretic Astartes of the Chaos Daemons page), or it is on another faction's pages (an ally) |
| crusade, crucible | not on Wahapedia's faction pages at all; the gate scans every catalogue row for the words |
| boarding actions | a detachment the catalogue file lists as left out (`excluded`, kind `detachment: …`), with its rule |

The three older files also list (`excluded`) what the retired BSData filter left out, each with its rule; that list is kept as a
record and is no input any more, but for its detachment entries.

## Which columns come from where

| Column | Source | Held by |
|---|---|---|
| `name`, `role`, `stats`, `ranged`, `melee`, `kw`, `rules` | GW's datasheet (Wahapedia), New Recruit's names | `numbers`, `keywords`, `choice`, `catalog` (nr: every list unit against its row) |
| `abilities` (`name`, `tag`, `text`) | GW (Wahapedia) | `words`, `catalog` texts |
| `base` | GW's base size guide | `bases` |
| `points` | GW (Wahapedia: YOUR … COSTS per copy, the unit sizes priced, "per <wargear> N") | `catalog` texts: the row's points are the page's |
| `composition` | GW's UNIT COMPOSITION | `catalog` composition |
| `options` | GW's "equipped with" and WARGEAR OPTIONS; on the three older catalogues the limits of a choice are New Recruit's as recorded | `catalog` options (every choice named by GW or a row of the datasheet; everything GW equips a choice or a row) |
| detachments: `name`, `dp`, `rule`, `enhancements`, `stratagems` | GW (Wahapedia faction page; Faction Pack) | `texts` |
| detachments: `dispositions` | the icons in the detachment's heading on Wahapedia's faction page | `dispositions` |
| detachments: `phases`, `turn`, `needs`, … | derived | `derive` |
| `aiStatus` | derived | `catalog` |

## The AI layers: "not read yet"

Two AI layers sit on top of the mechanical rows: the **custom summaries** (a stratagem's `gist`, a "When targeted" `def`) and
the **readings** (`mods`, `aura`, `guard`, a rule's `calcMods`, …: the app's reading of a rule into numbers, retired since; the Damage tab is a
calculator set by hand since 19 Dec 2026). Both stay
fingerprinted (`readOf`, `gistOf`, `defOf`) and reviewer-signed as today. A catalogue row no list has, and a detachment the
catalogue added, carry `aiStatus:'not-read'`: the app does not place their rules' lines yet, and the gate knows it (verify/catalog.js
fails a mark on a row that has readings, and a catalogue row without the mark that no list has). A phone import naming a detachment marked `aiStatus:'not-read'` is refused, the detachment named
("detachment Unending Swarm not imported: the app has not read this detachment yet …", builder.js), until it is read: a sheet built
with it would show nothing of what its rule, enhancements and stratagems do. Adding them, per datasheet or
detachment: write the readings (verify/derive.js gives the derivable ones: Damaged, riled-up, charge bonuses), `node
verify/tables.js --stamp` for the fingerprints, the reviewer's sign-off (`verify/review/`), then drop the mark.

**A read catalogue (`aiRead`).** A faction whose import must give a complete sheet for every unit and detachment it can place
(World Eaters) has its AI layers written for the whole catalogue: the hand file sets `aiRead: true` and holds, under `ai`, each
summary column (`sumAtk`, `sumDef`, `sumSt`, `sumFoe`, `sumOv`, a stratagem's `gist`) of a catalogue row's ability (`ai.datasheets
["<id>"]["<ability>"]`) and of a new detachment's rule, enhancement and stratagem (`ai.detachments["<id>"].rules|enhancements|
stratagems["<name>"]`), each with its fingerprint (`sumAtkOf`, …, of the GW text it was written from, as verify/tables.js computes
it); verify/from-waha.js writes them onto the rows and sets the catalogue's `aiRead`, and no row or detachment of it carries
`aiStatus`. Its readings are reader 1's (verify/effects-extract.js through effects-migrate) and reader 2's, agreed (agree.js), as for
the lists: verify/catalog-armies.js builds, for each detachment of the faction, one list the gate checks like the owner's (every
datasheet once with GW's default wargear, the abilities the detachment's rules give it as builder.js gives an import, each
enhancement on a CHARACTER its words allow). effects-migrate reads their sources into BOXES and verify/lines.js holds their placed
lines to their summaries and labels (LM, LN, L0), so an imported unit's sheet has its Damaged bands, every line and its summary.
These lists are no part of the app's ARMIES. verify/catalog.js fails an `aiStatus` on a read catalogue's row or detachment.

**The enhancements of a read detachment, in every catalogue** (3 Dec 2026). A detachment a list of the owner's uses is read (no
`aiStatus`), but an enhancement of it that no list holds once had no boxes and no summary: a phone import of a unit with it was refused
wherever the export showed a value it changes ("… is changed by a rule the app cannot name"; Parasitic Biomorphology after the
Healybois list dropped it). verify/catalog-armies.js also builds, for each read detachment of a catalogue that is not read (Tyranids,
Adeptus Custodes, Chaos Daemons), one list with each of its enhancements no list holds, on a read row of the faction (a datasheet a list
holds), the first CHARACTER (not EPIC HERO) its words allow, else any read row they allow (an Upgrade), with the abilities the detachment's
rules give it; its own abilities are the owner's lists' to place. So each one's boxes are in BOXES (AGREE as for the lists), its placed
lines hold their summaries (LM, LN), and the build names it. One no read row allows stays unread, refused as before (`CA.unplaced(D)`):
Combat Deployment (GRAV-ASSAULT TRANSPORT: only the Coronus Grav-carrier, a catalogue row not read), Lightning Descent and Leonine
Ferocity (SHIELD-CAPTAIN IN ALLARUS TERMINATOR ARMOUR: a catalogue row not read), Trygon Prime (Subterranean Assault, TRYGON: a catalogue row
not read), Soulstealer and Legion of Excess's four (SLAANESH: no SLAANESH datasheet is read), Droning Shroud and Font of Spores (Plague
Legion, NURGLE MONSTER: none read). Oblivion Knight (Null Maiden Vigil, ANATHEMA PSYKANA
model only) has no read CHARACTER its words allow: it goes on a Prosecutor Squad, the first read row they allow (Chameleonic and Stalker on
a Neurolictor, The Endless Gift, Cankerblight and Maggot Maws on the Beasts of Nurgle, likewise). Its words are read against the keywords the
detachment's rules give the bearer (Thralls of the First Prince's SHADOW LEGION), as builder.js reads an import's, GW's ’ and a keyword's '
alike (VON RYAN’S LEAPERS).

**A detachment read without a list** (7 Dec 2026: every Adeptus Custodes detachment, Solar Watch first, after a friend's Solar Watch list
was refused; 9 Dec 2026: the last six Tyranids and five Chaos Daemons detachments, so no detachment of data.js is marked `aiStatus` any
more and no catalogue file adds a detachment of its own).
A catalogue's detachment no list of the owner's uses is read as a list's would be: its text checked against Wahapedia's faction page
(verify/texts.js checks every detachment of a catalogued faction), its mark dropped and the catalogue file no longer listing it among the
detachments it adds (`detachmentRows`, as for Invasion Fleet when Basic Bitch took it), its gists and summary columns AI-written in data.js
(fingerprinted, reviewer-signed: verify/helpers.js judges them under `catalog`). verify/catalog-armies.js gives it one list with every
read row of the faction once (the abilities its rules give them) and each enhancement on a bearer as above, so the lines of its rule,
enhancements and stratagems are placed and held to their summaries (LM, LN) as a list's would be. Its rule's and stratagems' boxes were
already in BOXES (every detachment's are); its enhancements' come with the placement.
## A detachment's Restrictions (7 Dec 2026)

Some detachments' rules say which units an army in them may or may not include: Wrath of the Rock, Darkflight Pursuit and Inner Circle
Task Force ("**Restrictions:** Your army can include **DARK ANGELS** units, but it cannot include any **ADEPTUS ASTARTES** units drawn from
any other Chapter."), Deathwatch Support (DEATHWATCH units up to 500 points, no DEATHWATCH Warlord, a KILL TEAM unit's enhancements only
its own), Khorne Daemonkin (BLOOD LEGIONS units up to 500 / 1000 / 1500 pts by battle size, no BLOOD LEGIONS Warlord), Houndpack Lance
(three or more WAR DOG units), and the tagged detachments (Brazen Engines ONSLAUGHT, Hunting Warpack WAR DOGS, The Phaeron's Armoury
HYPERCRYPT: "cannot be taken with another … detachment"). The owner's decision ("Refuse, name rule"): an import that breaks one is refused,
the message naming the detachment, quoting GW's words and naming the offending units:

> detachment Wrath of the Rock not imported: GW’s rule says “Restrictions: Your army can include DARK ANGELS units, but it cannot include
> any ADEPTUS ASTARTES units drawn from any other Chapter.”: the list includes Deathwatch Terminator Squad (DEATHWATCH) and Corvus
> Blackstar (DEATHWATCH)

- **The table**: `verify/sources/restrictions.json`, one entry per restriction: the detachment, GW's exact words (a part of the
  detachment's rule text in data.js, which the gate step texts holds to GW's) and the check its words state: `exclude` (a unit whose
  datasheet has the keywords of `all` and a Faction keyword other than `factions`: GW's Space Marine Chapters, "If an ADEPTUS ASTARTES
  unit has a second Faction keyword on its datasheet, that Faction keyword is the name of that unit’s Chapter."), `cap` (the combined
  points of the units with the keywords of `with`, enhancements included, Core Rules 25.04; per battle size where the words give one),
  `warlord`, `require` (a minimum of units), `enhancements` (only this detachment's on a unit with the keywords), `tag`, `none` (no unit with
  a keyword of `any`, but one with a keyword of `except`: Shadow Legion's "you cannot include any **DAEMON PRINCE**, **DAEMON PRINCE WITH
  WINGS** or **EPIC HERO** units (excluding **BE’LAKOR**)"; keywords match exactly, read literally, so a keyword the words do not print
  is none of them: the Chaos Daemons Daemon Prince of Chaos (DAEMON PRINCE OF CHAOS, with or without wings) is allowed, the owner's
  decision of 9 Dec 2026, restrictions.json), and `unchecked`
  (a restriction the words do not let the app check: always refused, quoted, "the app cannot check this restriction"; none today).
- **In data.js**: `verify/build-index.js --write` writes the table into BUILD_INDEX `restrictions` (the gate's step build-parity checks
  it), after holding each entry's words to its detachment's rule, every keyword of its check to a bold keyword of the words, every number
  to the words; and it fails a read detachment's rule line that reads like a restriction (RESTRICTION, can / cannot / must include,
  WARLORD, drawn from, cannot exceed, combined points, a tag) that no entry quotes and the file's `notRestrictions` does not list with why.
- **builder.js** (`restrictionErrors`) checks a built list's units as mustered (an attached unit's leader and bodyguard each a unit),
  each with its datasheet's keywords, what its enhancement gives it (Disciple of Khorne's BLOOD LEGIONS in the place of WORLD EATERS)
  and the keywords the list's rules give it, and its GW points; **import.js** checks a copied list (a faction with no catalogue) the same
  way (`armyParts`: its units' datasheets by name, each part's points from its points note), and refuses one it cannot read.
- A detachment the app has not read (`aiStatus`) is refused before its restrictions are read; its restrictions need entries when it is
  read (the gate then asks for them). Shadow Legion (read 9 Dec 2026) has two: `none` above, and its HERETIC ASTARTES units' `cap` (500 /
  1000 / 1500 pts by battle size; a Chaos Daemons import holds no HERETIC ASTARTES unit, the catalogue having none, so only parts given
  reach it). Vanguard Onslaught's Vanguard Prime (the Deathleaper "can be your WARLORD") and Subterranean Assault's designer's note (a
  TRYGON selected as CHARACTER "can be selected as your WARLORD") allow, not restrict: `notRestrictions`, with why.
- The tests: verify/import-test.js section 7 (one refusal per kind, built and copied, and a list within them).

## An army rule's limits (8 Dec 2026)

Some army rules say what an army may include, and the owner's decision ("Yes, refuse those too") holds them as a detachment's Restrictions
are held: an import that breaks one is refused, the message naming the army rule, quoting GW's words (and the Core Rules sentence the check
stands on) and naming the offending units:

> list not imported: GW’s army rule Pact of Blood says “When mustering your army, unless specifically stated otherwise, you cannot select
> BLOOD LEGIONS as your Army Faction.”, and Core Rules 25.04 (Select Units) says “You can only select units with your faction keyword and
> units available to your army faction.”: the list includes Bloodletters and Bloodcrushers (BLOOD LEGIONS), and none of its detachments
> states otherwise

- **Space Marine Chapters** (Dark Angels, Ultramarines): "You cannot include units from more than one Chapter in your army." (`chapters`:
  a unit's Chapter is the Faction keyword its datasheet has besides ADEPTUS ASTARTES, GW's own definition in the rule). Deathwatch Support
  ("This is an exception to the Space Marine Chapters army rule, as well as to the specific Chapter restrictions listed in detachments.", GW's
  Deathwatch faction updates v1.7, 9 Dec 2026, "Change to:") lets its DEATHWATCH units in, and through the Chapter detachments' own Restrictions
  too (Wrath of the Rock, Darkflight Pursuit, Inner Circle Task Force, Blade of Ultramar: an `except` on their `exclude` entries, read by
  builder.js and held by verify/build-index.js as an army rule's). The 8 Dec 2026 ruling "Refuse (strict)" read the older words ("This an
  exception to the Space Marine Chapters Army Rules."); the newest GW text, followed literally, supersedes it (21 Dec 2026).
- **Anathema Psykana** (Adeptus Custodes): "You cannot select ANATHEMA PSYKANA as your army faction." (`armyFaction`) and "You cannot
  select an ANATHEMA PSYKANA model to be your WARLORD." (`warlord`), "unless otherwise stated": Null Maiden Vigil ("you can select a
  friendly ANATHEMA PSYKANA CHARACTER model to be your WARLORD") is the exception, only in a list that has it.
- **Pact of Sorcery** (Thousand Sons), **Pact of Excess** (Emperor's Children), **Pact of Blood** (World Eaters, added to data.js from
  Wahapedia's World Eaters page, Army Rules): no SCINTILLATING LEGIONS / LEGIONS OF EXCESS / BLOOD LEGIONS Army Faction (`armyFaction`),
  and so, by Core Rules 25.04, no unit of that Faction keyword unless a detachment of the list states otherwise (`faction`): Khorne
  Daemonkin's "You can include the **BLOOD LEGIONS** units in your army." No detachment in data.js states it for the other two.
- **The table**: `verify/sources/restrictions.json` `armyRules`, written into BUILD_INDEX `restrictions` keyed by the faction; the gate
  (verify/build-index.js, build-parity I) holds each entry's words to its army rule's text in data.js, every keyword of its check (and of
  an exception's units or Warlord) to a bold keyword, an exception's words to its detachment's rule text, a Core Rules sentence to
  Wahapedia's core rules, and fails every army rule's line that reads like a restriction (the pattern, now with "cannot select",
  "mustering" and "more than one Chapter", for detachments too) that no entry quotes and `notRestrictions` does not list with why.
- **builder.js** and **import.js** check them with the detachments' (`restrictionErrors`); a copied list's unit whose datasheet the app
  holds without keywords is read by its unit's keywords (the unit named), and a unit whose keywords the app does not have at all refuses
  ("the app cannot check this restriction").
- **Allies rules** (data.js RULES, the rule `FACTIONS[…].allies` names): their numbers only, the owner's decision ("Check caps only"):
  Daemonic Pact (Chaos Knights lists: LEGIONES DAEMONICA units up to 250 / 500 / 750 pts by battle size, `cap`; for each of KHORNE,
  TZEENTCH, NURGLE and SLAANESH no more non-BATTLELINE than BATTLELINE such units, `ratio`) and Assigned Agents (Imperial Knights lists:
  AGENTS OF THE IMPERIUM RETINUE, CHARACTER and REQUISITIONED units, at most 1 / 1 / 1, 2 / 2 / 1, 3 / 3 / 2 by battle size, its
  DEDICATED TRANSPORT units "as normal", `count`; a unit of none or two of those kinds: "the app cannot check this restriction").
  Deliberately not checked, quoted in the table's `unchecked`: their opening conditions ("If every model from your army has the
  **CHAOS KNIGHTS** or **HERETIC ASTARTES** keyword", "but every model in your army has the **IMPERIUM** keyword"); and Daemonic
  Pact's "None of these models can be your **WARLORD**, and they cannot be given Enhancements." (no number; `notRestrictions`).
- Not checked: Core Rules 25.04's own limits beyond these rules (a Warlord's unit with the Army Faction keyword, every unit of the Army
  Faction).
- The tests: verify/import-test.js section 8 (one refusal per kind, built and copied, the exceptions, one per allies cap, and lists within
  them: Infernal lance and Navigator sounds op build).

## A datasheet's own Warlord rules (9 Dec 2026)

Some datasheets say whether their model may or must be the Warlord. builder.js holds them for a built list, and import.js holds the second
for a copied list too:

- **"This model cannot be your WARLORD."** (the Deathleaper's Hunter Organism, the Exalted Flamer's Manifestation of Destruction, whose
  "cannot be given Enhancements" refuses an enhancement on it too): such a Warlord is refused, the ability quoted (rosterLegal), unless a
  detachment of the list takes that ability away ("**DEATHLEAPER** loses the Hunter Organism rule and can be your **WARLORD**.", Vanguard
  Onslaught's Vanguard Prime; the ability is then not on the unit's sheet).
- **"If this model is in your army, it must be your WARLORD."** (Supreme Commander: Angron, Be'lakor, Trajann Valoris, Lion El'Jonson in
  the catalogues; Ghazghkull Thraka, Magnus the Red, Belisarius Cawl, Thulia Ghuld, Roboute Guilliman, and The Silent King's "If this unit
  is in your army, …" in copied lists), with Core Rules 25.04 (Select Units): "Some units have a rule on their datasheet stating that they
  must be your WARLORD. If you want to include one or more of these units in your army, you must select one of them to be your WARLORD."
  A list with such a model of which none is its Warlord is refused, the ability quoted and every such unit named (`mustWarlordErrors`;
  two of them name 25.04 too); one of them the Warlord builds (Purge goes the foe: Belisarius Cawl the Warlord, Thulia Ghuld in it):

  > unit Lion El’Jonson not imported: GW’s datasheet Lion El’Jonson says “Supreme Commander: If this model is in your army, it must be
  > your WARLORD.”, and the list’s Warlord is Azrael

  Refused with "the app cannot …", never guessed: such words in any other form (a condition; none in data.js today), a copied list that
  does not say which model of the unit is its Warlord, and a model a rule of the list may say cannot be the Warlord, since 25.04 says
  "Rules that state that a model cannot be your WARLORD take precedence over ones that require it to be your WARLORD." (a detachment's or
  army rule's `warlord` entry its keywords meet, or an allies rule that lets it in, Daemonic Pact's "None of these models can be your
  **WARLORD**" being unchecked; no list reaches this today). A copied list whose Warlord's unit it does not place ('?') and which holds no
  such model, with such a model in another unit, is refused, the Warlord said to be "a model of <its unit's models> (the list does not say
  which)": none of them can be such a model.
- The tests: verify/import-test.js section 6 (the Deathleaper and the Exalted Flamer; The Risen and Standard with the Warlord moved;
  Purge goes the foe's two, and parts given for the cases the app cannot check).

## The gate

`verify/catalog.js` (step `catalog` of `node verify/run.js`), every check against Wahapedia's cached pages and the lists:
- **filter**: nothing of Legends, Crusade or the Crucible in any row or detachment;
- **complete**: the rows are exactly the faction page's current datasheets of the faction's own book; the faction's detachments in
  data.js are exactly the page's headings (less the ones the file leaves out);
- **tables**, **nr**: every row is in DATASHEETS, and every list unit's rows are its catalogue row's, but for what a rule changes;
- **composition**, **options**: against UNIT COMPOSITION and WARGEAR OPTIONS, as above. New Recruit's way of holding GW's datasheet
  (its model name, a loadout it names as a bundle) is declared in `verify/deviations-catalog.json` with GW's lines as evidence;
- **texts**: every ability's words on the datasheet page or in GW's update document; the points GW's.

What it does not do: read the limits of a wargear choice out of GW's sentences. On the three older catalogues those limits are
New Recruit's as recorded before 22 Nov 2026.

Every other gate step that reaches datasheets through a list's units also walks the DATASHEETS rows no list has (`numbers`,
`keywords`, `words`, `bases`, `fingerprints`, `helpers`, `readings`), and `texts` and `dispositions` every catalogue detachment.
