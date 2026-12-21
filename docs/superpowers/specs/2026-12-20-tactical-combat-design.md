# Tactical Combat Rebuild — Design

**Date:** 2026-12-20
**Status:** Draft for review
**Branch at time of writing:** `claudefixes` (after commit `047237d`, the seven combat/wiring bug fixes)

## 1. Intent

Combat in Galactic Odyssey has one real action. With 3 AP per turn, Attack (2 AP) + Block (1 AP) is the best
turn almost every time; for a Warrior, Power Strike is spammed until energy runs out, then it's Attack + Block.
The enemy makes one attack per turn with no warning, so defending is a blind tax rather than a decision, and
Block (50% cut) strictly beats Dodge (30% chance). Fights are always one enemy. Energy refills to full after
every fight, so every fight opens the same way. Most fights are random filler: about a quarter of "explore"
clicks start one, and every win auto-rolls the next event two seconds later.

The owner wants fights that are **interesting to think about** and **part of the story**. This rebuild replaces the
combat engine so that every turn is a decision made with information, and so that story fights are written set
pieces whose outcomes — including losing — move the story.

## 2. Decisions made by the owner

These were settled in conversation and are not open:

| # | Decision |
|---|---|
| D1 | **Test the read, not reflexes.** Fights stay turn-based. Every enemy shows its next move (its *intent*) before you act. No timing inputs, no parry window. |
| D2 | **Small groups.** Normal fights have 2–3 enemies; some are a single big monster. |
| D3 | **Companion fights on its own.** It is a unit on the field with HP, acts by itself each round, can be targeted, and its intent is shown. |
| D4 | **Momentum per fight.** Specials are paid with Momentum, which starts at 0 each fight and is earned during it. |
| D5 | **Written fights plus avoidable random ones.** Story fights are authored set pieces. Random encounters still happen, less often, and open as a situation you can sneak, talk, or pay your way out of. |
| D6 | **Losing is a story branch.** A written fight can say what losing means. Fights without a written loss fall back to a setback (§7). |
| D7 | **Content at ship time: the existing story fights.** The 16 scripted fights and 4 bosses become written group encounters; the main story's "kill N" steps become written fights; main-story fights get loss branches. Dialogue is drafted by the builder for the owner to edit. |
| D8 | **New engine, one switch.** Build a new combat engine beside the old one; switch over in one change in `game.js`; then retire the old engine. |
| D9 | **Planet bosses are story finales.** Overlord Xylar ends the Federation Act II path, The Great Sandworm ends the Corsair Act II path, Void Stalker Alpha guards the Act III summit for every path. The Syndicate Act II path ends on a written group fight (§8.4). |

## 3. Goals, non-goals, anti-goals

**Goals**
- Every turn has a real decision; no single action is best across fights or across turns of one fight.
- Defending is chosen with information and is rewarded (it earns Momentum).
- Each class plays differently: Warrior controls the field, Rogue removes one target fast, Scientist controls timing.
- Story fights are written set pieces with consequences for winning and losing, using the existing story-flag system
  (`storyline.variables`, `setFlags`/`incFlags`, `requires.flag`).
- Combat logic is pure and unit-testable without a browser; enemy behaviour lives in `data/`, not in `if (name === …)` branches.

**Non-goals**
- Real-time or timing inputs (may come later as an optional extra, not in this design).
- Collapsing the per-class quest copies (`story_act1_warrior` etc.) into single quests.
- Ship-to-ship combat (`systems/ship.js` tactical events) and the Fleet Command roadmap item.
- New story beyond the existing fights (no new quests or acts).
- New art. New enemies fall back to emoji in the viewscreen, which `data/imagery.js` already supports.
- Final balance. Numbers in this document are starting values for tuning.

**Anti-goals** (failure even if it technically works)
- Fights that are longer without being deeper. Targets: normal fights 3–5 rounds; set pieces 6–10 rounds.
- A new dominant button replacing the old one.
- Random filler you must grind through to progress.
- Losing that throws away the player's progress.

## 4. Approaches considered

| Approach | Trade-off | Chosen? |
|---|---|---|
| **New engine, one switch.** New pure modules under `systems/combat/`; separate render module; old `combat.js` stays live until one switch in `game.js`. | Cleanest result; logic testable without a browser; groups designed in from the start; removes duplication. Game plays old combat until the switch; 11 test files that import `combat.js` get replaced; everything touching combat must be ported before the switch. | **Yes (D8)** |
| Evolve `combat.js` in place, one playable step at a time. | Always playable, existing tests guard each step. But "the one current enemy" is read in 133 places (119 in `combat.js`), so the switch to groups halfway through reworks every earlier step, on top of a 2,100-line file with logic and DOM mixed (51 DOM touches). | No |
| New engine, switched by fight type (story fights first, random later). | Playable throughout; new system proven early. Two combat systems live side by side, and every hook must work in both. | No |

## 5. Architecture

### 5.1 Modules

```
systems/combat/              ← NEW. Pure logic: no DOM, no imports from systems/ui, no global state.
  engine.js                  ← public API (below); orchestrates phases
  encounter.js               ← build a combat state from an encounter definition + context (scaling, groups)
  actions.js                 ← resolve player actions (attack, block, dodge, items, specials, orders, stance)
  intents.js                 ← choose and preview enemy intents from move lists
  damage.js                  ← damage formula, crits, resistances, elements and combos
  statuses.js                ← status effects, durations, Break gauge
  momentum.js                ← earning/spending rules and caps
  companion-ai.js            ← companion behaviour per role, orders
systems/combat-controller.js ← NEW. The only stateful/side-effecting combat code: owns state.combat, builds the
                               read-only context, calls the engine, applies outcomes to the game (XP, loot,
                               credits, flags, quest steps, trust, achievements, medbay heal), drives UI/dialogue.
systems/ui/combat-ui.js      ← NEW. Renders from state.combat; dispatches clicks to the controller; no rules.
data/encounters.js           ← NEW. Written encounters + random encounter groups per location.
data/class-kits.js           ← NEW. Per-class and per-skill combat actions with AP/Momentum costs.
data/enemies.js              ← EXTENDED. role, moves, resistances, evasion, surrender, hiddenIntent, onDeath.
data/companions.js           ← EXTENDED. combat stats, behaviour, callout lines.
```

**Engine API (shape, not final names):**

```js
createCombat(encounterDef, context, rng)            -> { combat, events }
applyPlayerAction(combat, action, context, rng)     -> { combat, events }   // action = { id, targetUid? }
endPlayerTurn(combat, context, rng)                 -> { combat, events }   // runs companion + enemy phases, next round start
resolveChoice(combat, choiceId, context, rng)       -> { combat, events }   // surrender/boss-offer/environment choices
```

- `context` is a read-only snapshot the controller builds from existing systems: effective stats
  (`getEffectiveStats`), skill passives (`getPassiveBonus`), unlocked skills/specializations, cybernetics and
  synergies, difficulty modifiers, location environment, scanner level, active companion record, faction standing.
- `rng` is injected (a function returning [0,1)), so tests are deterministic with a seeded RNG.
- `events` is an ordered list the controller turns into log lines, dialogue, viewscreen updates and the final
  outcome (`{ type: 'win' | 'lose' | 'avoided', ... }`). There is no mid-fight flee (unchanged from today);
  avoidance happens before the fight (§8.2).
- Engine functions must not mutate their inputs or touch globals/DOM. Internal technique (cloning, immutable
  updates) is the builder's call.

### 5.2 Combat state shape (`state.combat`)

```js
{
  encounterId, round, phase,                // phase: 'player' | 'companion' | 'enemy' | 'choice' | 'ended'
  player:    { hp, maxHp, ap, maxAp, momentum, maxMomentum, stance, statuses: [], targetUid },
  companion: { id, hp, maxHp, defense, statuses: [], downed, intent, order } | null,
  enemies:   [{ uid, name, role, hp, maxHp, attack, defense, breakCurrent, breakMax,
                statuses: [], intent, charge, isBoss, phase, surrendered, defeated }],
  pendingChoice: null | { kind: 'surrender' | 'bossOffer' | 'environment', ... },
  flagsToSet: {}, outcome: null
}
```

`state.enemy`, `state.enemyStatusEffects`, `state.playerStatusEffects`, `state.combatStance`,
`state.companionCooldown`, `state.targetLockStacks` and `state.emergencyNanitesTriggered` are retired at the switch.

### 5.3 Round structure

1. **Round start:** status ticks (DoT, regen, glitches), AP refill (modified by Frozen/AP drain/Overclock), Break
   recovery, environment effects.
2. **Player phase:** spend AP on actions, each with a target where relevant. Intents of all enemies and the
   companion are visible throughout.
3. **Companion phase:** the companion carries out its shown intent (or the order you gave it).
4. **Enemy phase:** enemies act **left to right** in their displayed order, each carrying out its shown intent. After
   acting, each enemy picks its next intent, so it is visible during the next player phase.

The first round's intents are chosen when the encounter starts. If a random encounter's avoid-roll failed (§8.2),
the enemy phase runs once before the first player phase.

## 6. Rules

### 6.1 Intents (D1)

- Each enemy template has a `moves` list and a `pattern` (weighted random, fixed sequence, or conditional — e.g.
  "repair an ally below 50% HP"). Move kinds:
  - `attack` — one hit on a target
  - `multi` — several smaller hits
  - `heavy` — a charged attack: announced one or more rounds ahead with a countdown, then fires
  - `support` — repair, shield or buff an ally
  - `debuff` — AP drain, freeze, Momentum drain
  - `guard` — reduce incoming damage this round
- Target rules: `player`, `companion`, `weakest` (lowest current HP of player/companion), `allyLowestHp`, `self`.
- **Intents show exact numbers by default**, computed against the target's current defense, before Block.
- Enemies with `hiddenIntent: true` show "???" unless the player has the Scanner Array at level ≥ 2 or is a
  Scientist (starting rule; tune later). The Void Stalker Alpha's cloaked phase uses this.
- **Interrupts:** a `heavy` move being charged is cancelled if its enemy becomes Broken or Stunned before it fires.

### 6.2 Player actions and AP

AP stays at 3 per round (`warrior_adrenaline` still grants +1). Starting costs:

| Action | AP | Momentum | Effect |
|---|---|---|---|
| Attack | 1 | earns +1 on hit | Basic hit on the target; 10 stagger |
| Block | 1 | earns +1 (see 6.3) | Halves every hit aimed at you this enemy phase |
| Dodge | 1 | earns +1 (see 6.3) | Fully negates the **first single hit** aimed at you this enemy phase. Doesn't stop the remaining hits of a `multi`, or DoT |
| Item | 1 | — | Uses a combat item; grenades now target (Frag hits all enemies; EMP one enemy and counts as a stun) |
| Order companion | 1 | — | Override the companion's next action (choose ability + target) |
| Change stance | 1 | — | As today |
| Class specials / active skills | 1–2 | 2–4 spent | See 6.4 |

Block now beats Dodge only against multi-hits; Dodge beats Block against one big hit. That ends the current
strict dominance.

### 6.3 Momentum (D4)

- Starts at **0** each fight; max **5** (shown like the AP capsules).
- **Earn:** basic attack that hits **+1** · interrupt a charged `heavy` **+2** · kill an enemy **+2** · companion
  damages your current target **+1** (once per round) · **negate a telegraphed hit** with Block or Dodge **+1**
  (once per round). The last one is the point: reading the enemy pays you, it doesn't only protect you.
- **Spend:** specials and most active skills (6.4). Power Strike can never be the first action of a fight.
- **Energy leaves combat.** Everything that drained energy now drains Momentum (Solar Radiation: −1 at round
  end; Security Sentinel: a `debuff` move that drains 2). Energy as a stat may remain outside combat only if
  something non-combat uses it; otherwise it is removed (builder checks usages).

### 6.4 Class kits (starting proposal; lives in `data/class-kits.js`)

**Setups** are new, cost no Momentum, and make the next special against that target stronger.

| Class | Action | AP | Mom. | Effect |
|---|---|---|---|---|
| Warrior | **Sunder** (new setup) | 1 | 0 | Target is *Exposed* for 2 rounds: next special against it deals 3× stagger |
| Warrior | Power Strike | 2 | 3 | 1.5× damage, 40 stagger — the main way to cancel a charge |
| Warrior | Whirlwind (skill) | 2 | 4 | 1× damage to **all** enemies, 25 stagger each |
| Warrior | Shield Wall (skill) | 1 | 2 | +8 DEF to you **and** the companion for 2 rounds |
| Rogue | **Mark** (new setup) | 1 | 0 | Target is *Marked* for 2 rounds: next special against it deals ×1.5 |
| Rogue | Assassinate | 2 | 3 | 2.5× damage, guaranteed crit |
| Rogue | Shadow Strike (skill) | 2 | 3 | 2× damage + poison |
| Rogue | Smoke Bomb (skill) | 1 | 2 | You and the companion each negate the next single hit, for 2 rounds |
| Scientist | **Stasis** (new setup) | 1 | 2 | Target's intent is delayed one round (a charge keeps its countdown) |
| Scientist | Shield Boost | 2 | 2 | +5 DEF for 3 rounds, on you or the companion |
| Scientist | Overload (skill) | 2 | 4 | Plasma 2×, defense shred, Shock combo |
| Scientist | Nanite Repair (skill) | 1 | 3 | Heal 40 and cleanse, on you or the companion |
| Scientist | Acid Spray (skill) | 1 | 2 | Plasma 1.5× + Melted |
| Any (spec) | Overdrive Strikes | 2 | 3 | 1.8× damage, 40 stagger |
| Any (spec) | System Override | 2 | 4 | Stun 1 round (cancels the intent). Bosses are delayed one round instead of stunned |

**Stances** keep their current identities and gain a Momentum hook:

| Stance | Effect |
|---|---|
| Vanguard | +DEF as today; **taunts**: enemy intents targeting `weakest`/`companion` retarget to you; +1 Momentum when you Block a hit |
| Berserker | +stagger, −DEF as today; crits earn +1 Momentum |
| Shadow | Next attack is a guaranteed crit; can't Block/Dodge (as today) |
| Skirmisher | First Item or Order each round costs 0 AP |
| Support Overclock | +1 AP per round; max Momentum −1 |
| Disruption | Attacks apply a random elemental status (as today) |

### 6.5 Damage, statuses, Break

- Damage formula, crits, elements (Physical, Thermal, Cryo, Plasma, Corrosive) and combos (Shatter, Shock)
  carry over from `combat.js`. Elements become setups (Freeze → Shatter).
- **Weapon damage type becomes an item field** (`damageType` in `data/items.js`), replacing the weapon-name
  substring guess in `getPlayerDamageType`.
- **Enemy quirks become data:** `resistances` (e.g. Ashen Hulk: Thermal/Plasma ×0.5, Cryo ×1.5), `evasion`
  (Eldritch Shade: Physical 90%), `onDeath` (Magma Elemental: explodes, 15 damage + burn), moves for the Cryo
  Drake's freezing crit, the Frost parasite's AP drain and the Security Sentinel's drain.
- **Break:** per-enemy gauge, as today (and as fixed in `047237d`: it refills when the enemy recovers).
  **Broken lasts through the player's next phase**, so the 2× damage window is usable. A Broken enemy skips its
  next action and loses any charge.

### 6.5a Group scaling and rewards *(builder-read calls)*

- **Scaling:** individual enemies keep today's level/hazard/difficulty scaling, but a group is **budgeted**: the
  group's total HP × attack should land around 1.3–1.6× a single scaled enemy of today at the same level, so a
  three-enemy fight is harder than today's fight without being three times harder. Tune with the balance script (§10).
- **Rewards:** XP and credits are summed over defeated enemies using today's per-enemy formula; loot rolls once per
  enemy with today's drop tables and equipment chance. A **surrendered** enemy counts as defeated for rewards and
  for quest kill progress.
- **Avoiding** a random encounter (sneak/talk/pay/wave-through) grants 50% of the group's XP and no loot or credits,
  so avoiding is a real option rather than a loss.
- Fewer fights means less XP overall: the builder rechecks the leveling pace against the converted main story and
  adjusts quest/encounter XP so a story playthrough reaches roughly the same levels as today.

### 6.6 Companion (D3)

- On the field with HP and defense from its record level (`data/companions.js` gets base combat stats).
- Acts after the player, before enemies, according to its role:
  - **Vance (guard):** shields or covers the most-threatened ally; can draw an enemy's attack.
  - **Lyra (medic):** heals the lowest-HP ally below 60%, cleanses, otherwise attacks.
  - **Apex (striker):** shoots supports first, then the weakest enemy.
- Its intent is shown like an enemy's ("💚 Heal you +30").
- **Order (1 AP):** override its next action — choose one of its abilities and a target.
- **Downed** at 0 HP: out for the rest of the fight, back afterwards at 1 HP or full after medbay; **−5 trust**.
- **Saved:** when your taunt/cover/Shield Wall negates an intent that targeted the companion: **+2 trust** and a
  banter line, at most once per fight.
- The current cooldown button and `companionCooldown` go away. Crew directives (passive stat bonuses) stay as they are.

### 6.7 Existing progression, mapped

Carried over unchanged: `attack`, `defense`, `critChance`, `emergencyHeal`, `turnRegen`, `healOnKill`,
`healMultiplier`, `opportunistDmg`, `plasmaDmgMultiplier`, `staggerMultiplier`, `glitchImmunity`, `maxAp`.

| Today | Becomes |
|---|---|
| `dodgeChance` (Rogue Evasion, Synaptic Accelerator +15%) | Passive evasion chance on any hit (Evasion 10%, Synaptic Accelerator 5%) |
| `energySiphon` (spec) | +1 extra Momentum on your first basic attack each round |
| `sci_energymatrix` (maxEnergy, energyRegen) | +1 max Momentum and start each fight with 1 Momentum |
| `rogue_fleeting_shadow` (dodge refund) | A successful Dodge refunds 1 AP (as today) and +1 Momentum |
| Sub-dermal Plating (15% damage → energy drain) | Flat 10% damage reduction |
| Cybernetic Overcharge synergy (−10 energy) | Specials cost 1 less Momentum (minimum 1) |
| Reflex Boosters, Targeting Matrix, Target Lock, Neural Overdrive, Nanite Shielding, instability glitches | Unchanged in effect, re-expressed against the new state |
| Environments | High Gravity: Attack and Dodge +1 AP. Solar Radiation: −1 Momentum at round end. Vacuum: oxygen drain as today |

Skill and synergy **descriptions** must be updated to match (two already don't: Energy Siphon and Emergency Nanites).

## 7. Losing (D6)

- A written encounter may define `onLose`: `{ text, speaker?, setFlags?, incFlags?, questStep? }`. The quest
  advances to `questStep` (a loss branch) instead of retrying.
- **Loss branches rejoin the main path within one or two steps** (no new acts or quests — D7 excludes new story).
  What losing costs is the win's rewards, any reputation the branch writes, and a flag (e.g. `reaver_escaped`)
  that later content can react to. Making later content react to those flags is follow-up work, not this design.
- With no `onLose` — and always for random encounters — the **setback** applies: you wake on your ship at your
  current location with 50% HP, lose 10% of credits, the quest step stays where it was so you can retry.
- The derelict keeps its own rule (`failRun`: lose unsecured loot, 25% max HP).
- The "try again" defeat screen that reloads the page is removed.

## 8. Encounters (D5, D7)

### 8.1 Written encounters (`data/encounters.js`)

```js
act2_fed_hangar_ambush: {
  enemies: ['Void Corsair Reaver', 'Void Corsair Reaver', 'Corsair Gunner'],   // 1–3, or a boss + adds
  intro:   { speaker: 'vance', text: '...' },                                     // shown before round 1
  beats:   [ { when: { enemyHpBelow: 0.5, enemy: 0 }, line: { speaker: 'reaver', text: '...' } } ],
  environment: [ { id: 'drop_crane', label: 'Drop the cargo crane', ap: 2, roll: { attribute: 'strength', dc: 13 },
                   effect: { damageAll: 25 } } ],
  onWin:  { setFlags: { hangar_held: true } },
  onLose: { text: '...', setFlags: { reaver_escaped: true }, questStep: 6 }
}
```

- Enemies may set `surrender: true` (human foes). At ≤25% HP, once, the fight pauses on a choice:
  **Spare** / **Execute** / **Interrogate** (a roll). The enemy leaves the fight; flags and faction reputation are written.
- Boss phases gain a `line` and may offer a deal (`offer` → a choice that can end the fight with an outcome).
- Companion callouts: `data/companions.js` gets lines keyed by intent kind (e.g. a `support` or `heavy` intent).

### 8.2 Random encounters

- Combat share of explore events drops from ~25% to ~10% (`systems/events.js`).
- Each location has groups in `data/encounters.js` (e.g. "Xenobot patrol: 2 Xenobots + 1 Repair Drone"). These
  groups replace the `locations` filter on enemy templates for random fights. Void Corsair Reavers join groups at
  Nebula Outpost and Norkon Outpost (where `generateDynamicQuest` already sends Reaver bounties).
- Each group has a `faction` (`federation`, `corsairs`, `syndicate`, or `null` for monsters and robots). Talk
  needs a non-null faction or a human group; **Pay** works on corsairs and syndicate groups (the Federation can't
  be bribed); monsters and robots can only be fought or snuck past.
- A random encounter opens as a **situation card** listing who is there, with options:
  - **Fight**
  - **Sneak past** — agility roll, DC 10 + location hazard level
  - **Talk them down** — charisma roll; only for factions/humans
  - **Pay them off** — credits (20 × player level); only for factions that take bribes
  - Rolls reuse the existing d20 engine (`executeDialogueRoll` / `showDialogueRoll`). A failed roll starts the fight
    with the enemies acting first.
- Faction standing: ≥ +30 with the group's faction adds **Wave through** (free pass); ≤ −30 removes Talk and Pay.
- Winning no longer auto-rolls the next event; the player chooses when to explore again.
- Derelict room fights use derelict groups and are **not** avoidable (it's a dungeon run). The boss room uses a
  written encounter for the Void Sentinel Alpha.
- Faction travel ambushes (`systems/locations.js`, inline enemy templates today) move to written encounters.

### 8.3 New enemies needed for groups

No support-role enemies exist today. Add a small number (starting proposal: **Repair Drone** for robotic groups and
**Corsair Gunner** / **Corsair Medic** for corsair groups). Final list is the builder's call, kept minimal.

### 8.4 Content conversion (D7)

**Scripted fights (16 sites → 4 written encounters, shared by each quest's class copies):**

| Quest (and its `_warrior` / `_rogue` / `_scientist` copies) | Step / choice | Today | Becomes |
|---|---|---|---|
| `story_act1` | 3 / 0 "Security Breach!" | 1 Xenobot | written group |
| `story_act2_fed` | 3 / 0 "Ambush in the Hangar!" | 1 Void Corsair Reaver | written group |
| `story_act2_cor` | 3 / 0 "Security Overload!" | 1 Xenobot | written group |
| `story_act2_syn` | 3 / 0 "Radiation Purge!" | 1 Xenobot | written group |

**Main-story kill steps → written fights.** A kill-N step becomes one written fight (groups capped at 3; larger N
become two waves in one encounter). Per-class copies keep their own enemy choice (e.g. Rogue copies fight Reavers).
`quest_001` and `quest_003` are top-level kill quests with no `steps`; each gets a single `encounter` step.

| Quest | Base | Warrior | Rogue | Scientist |
|---|---|---|---|---|
| `quest_001` | 3 Xenobot | — | — | — |
| `quest_003` | 5 Plasmavore | — | — | — |
| `story_01` step 0 | 1 Xenobot | 2 Xenobot | 1 Reaver | 1 Xenobot |
| `quest_branch_01` step 0 | 2 Xenobot | 4 Xenobot | 2 Reaver | 2 Xenobot |
| `story_act1` step 0 | 3 Xenobot | 6 Xenobot | 3 Reaver | 3 Xenobot |
| `story_act2_fed` step 0 | 3 Reaver | 6 Reaver | 3 Reaver | 3 Xenobot |

**Bosses (D9):** each becomes a written encounter (boss plus adds where it helps the read), with phase lines and a
main-story `onLose`:

| Boss | Where it appears |
|---|---|
| Overlord Xylar | Finale of `story_act2_fed` (Terra Prime) and its class copies |
| The Great Sandworm | Finale of `story_act2_cor` (Xylo Delta) and its class copies |
| Void Stalker Alpha | Guards the Act III summit in `story_act3` (Nebula Outpost) and its class copies, for every path; its cloaked phase uses `hiddenIntent` |
| *(none — Norkon has no boss)* | `story_act2_syn` and its class copies end on a written group fight |
| Void Sentinel Alpha | Derelict boss room, as today |

The finale goes just before each path's alignment/turn-in step; exact step placement is the builder's call.

**Loss branches:** every main-story written fight gets an `onLose` with a short loss branch (a quest step and flags).
Side and random fights use the setback.

**Dialogue:** the builder drafts intros, beats, surrender lines, boss lines and loss text in the existing voice
(`docs/lore.md`), marked as drafts for the owner to edit.

### 8.5 Quest engine changes

- `triggerCombat` takes `{ encounter: '<id>' }` instead of `{ enemyName, boss }`. (`encounterEnemyByName`, added in
  `047237d`, is retired with the old engine.)
- New step type **`encounter`**: when the step becomes current, it offers an "Engage" choice that starts the
  encounter; a win completes the step; a loss follows the encounter's `onLose` or the setback.
- Kill-count progress (`checkQuestProgress('kill', name)`) still fires per enemy defeated, so bounties and side
  quests keep working with groups.

## 9. Integration and the switch

Everything that touches combat today, and what happens to it:

| Caller | Today | After the switch |
|---|---|---|
| `game.js` | wires `combat.js` | wires `combat-controller.js` + `combat-ui.js` (the switch) |
| `systems/events.js` | `encounterEnemy()` | situation card → controller |
| `systems/quests.js` | `encounterEnemyByName` / `encounterBoss` | `startEncounter(id)`; new `encounter` step type |
| `systems/derelict.js` | `encounterEnemy` / `encounterBoss` | derelict group / written boss encounter |
| `systems/locations.js` | inline ambush templates | written ambush encounters |
| `systems/inventory.js` | combat item menu mutates `state.enemy` | items become engine actions |
| `systems/saveload.js` | saves `state.enemy` + status lists | saves `state.combat`; old saves with an in-progress fight load into exploring (fight dropped) |
| `systems/ui.js` | `updateCombatLog`, status icons | combat log rendered by `combat-ui.js` |
| `index.html` | combat screen markup + `onclick="playerAttack()"` etc. | new combat screen markup |
| achievements, medbay heal, XP/loot/credits | inside `winCombat` | applied by the controller from the outcome |
| viewscreen scene | one enemy's art | the boss if present, otherwise the first enemy; emoji fallback as today |

**Retiring the old engine:** after the switch, `systems/combat.js` and the tests that target it are removed —
**with the owner's explicit OK** (house rule: never delete files without asking).

**Styling:** the new combat screen uses vanilla CSS in `style.css` with custom properties, not new Tailwind classes
(owner's preference; the rest of the page's Tailwind CDN usage is out of scope).

### 9.1 Combat screen (text sketch; final layout is the builder's call)

```
┌─────────────────────────────── ROUND 2 ───────────────────────────────┐
│  [Repair Drone]          [Corsair Brute]            [Corsair Gunner]  │
│  HP ███░░ 30/40          HP █████ 90/90             HP ███░ 35/45     │
│  BRK ██░░                BRK ████                   BRK ███           │
│  🛠️ Repair Brute +20     🔥 Slam 40  ⏳ next round   🎯 Aim → Lyra 18  │
│                                                                       │
│  YOU   HP 80/120   AP ●●○   MOMENTUM ◆◆◆◇◇   Stance: Vanguard         │
│  LYRA  HP 40/60    Next: 💚 Heal you +30                              │
│                                                                       │
│  [Attack 1] [Block 1] [Dodge 1] [Item 1] [Order Lyra 1] [Stance 1]    │
│  [Sunder 1] [Power Strike 2·◆3] [Whirlwind 2·◆4]          [End Turn]  │
└───────────────────────────────────────────────────────────────────────┘
```

Clicking an enemy selects it as the target. Enemies act left to right.

## 10. Testing

- **Engine:** unit tests per module with a seeded RNG, no DOM: intents and previews, interrupts, Momentum earn/spend
  and caps, Block vs Dodge vs multi-hit, Break and the 2× window, companion AI and orders, surrender, boss phases,
  losing/setback outcome, each class action, each mapped passive/synergy (§6.7).
- **Data integrity** (extend `tests/data/`): every encounter's enemies exist; every move/target rule is valid;
  every quest `triggerCombat.encounter` and `encounter` step resolves; every class-kit entry references a real skill id.
- **Controller and UI** under jsdom: outcome application (XP, loot, flags, quest steps, trust), render from state.
- **Wiring:** extend `tests/systems/wiring.test.js` (boots the real `game.js`) to cover a written encounter from a
  quest, the derelict boss, a random situation card, and a loss branch.
- **Balance check (optional, recommended):** a small script that plays N seeded fights per class with simple
  policies (e.g. "always Attack+Block", "always special") and reports win rate and rounds, to catch a new dominant
  button (anti-goal) before playtesting.

Run the suite with `npm test` (or `node node_modules/jest/bin/jest.js`).

## 11. Known issues found during design

- **Rogue's first story quest is blocked today.** `story_01_rogue` step 0 needs one Void Corsair Reaver kill, but
  Reavers spawn only in travel ambushes when Corsair standing is below −30, and every character starts at 0. The
  same applies to the Reaver bounties `generateDynamicQuest` offers at Nebula Outpost and Norkon Outpost. This
  design fixes the story steps by making them written fights (§8.4); the bounties need Reavers in the Nebula/Norkon
  random groups (§8.2).
- Overload pushes a new `defenseBreak` each cast without replacing the old one (harmless; doesn't stack).
- The derelict sets `state.currentLocation = 'derelict'` around encounters without try/finally.

## 12. Left to the builder

- All tuning numbers (they are starting values here), within the anti-goal targets in §3.
- Move lists and patterns per enemy; which existing enemies get `surrender`; the minimal set of new support enemies.
- Internal module structure and state-update technique, within §5's purity rule.
- Exact screen layout and CSS, starting from §9.1.
- Draft dialogue for all written content, for the owner to edit.
- Build order inside the plan (suggested: engine + tests → controller + UI behind the old engine → ports → switch →
  content conversion → retire old engine with the owner's OK).

## 13. Open questions (owner)

**Q1. Where do the three planet bosses appear?** No quest triggers Overlord Xylar (Terra Prime), The Great Sandworm
(Xylo Delta) or Void Stalker Alpha (Nebula Outpost) today. The main story is set at: Act II Federation — Terra Prime;
Act II Corsair — Xylo Delta; Act II Syndicate — Norkon Outpost; Act III — Nebula Outpost. Options:
(a) **Story finales:** Xylar ends the Federation Act II path, the Sandworm ends the Corsair Act II path, Void Stalker
Alpha guards the Act III summit for everyone; the Syndicate path (Norkon has no boss) ends on a written group fight.
(b) **Planet contracts:** each boss is the finale of a one-off job-board contract on its planet (side content).
(c) **Leave them out** of this release; they stay unreachable as today.
**Answered 2026-12-20: (a) story finales** — recorded as D9 and in §8.4.

No open questions remain.
