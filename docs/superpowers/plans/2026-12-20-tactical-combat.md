# Tactical Combat Rebuild — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single-enemy, energy-based combat engine with a turn-based group combat engine. Enemies show their intents, a companion acts on the field, specials are paid with per-fight Momentum, and story fights are written encounters whose outcomes, losses included, move the story.

**Architecture:** A pure engine in `systems/combat/`: no DOM, no global state, RNG injected, inputs never mutated. A single stateful `systems/combat-controller.js` builds a read-only context from the existing systems, calls the engine and applies outcomes to the game. `systems/ui/combat-ui.js` renders from `state.combat`. The old `systems/combat.js` stays wired until one switch in `game.js` (Task 17), and is retired afterwards only with the owner's OK (Task 20).

**Tech Stack:** Vanilla JS ES6 modules, HTML5, vanilla CSS. Jest 29 with babel-jest (jsdom by default; engine tests use `@jest-environment node`).

**Spec:** [`docs/superpowers/specs/2026-12-20-tactical-combat-design.md`](../specs/2026-12-20-tactical-combat-design.md). Read it alongside this plan. Section references (§) point to it.

## Global Constraints

- Vanilla JS ES6 modules only: no framework, bundler or TypeScript.
- `systems/combat/*` modules must not touch the DOM, import from `systems/ui`, read or write globals, or mutate their inputs. Randomness comes only from the injected `rng` (a function returning a number in [0,1)).
- Fail loudly: unknown encounter, enemy, move, action or target **throws**. No silent fallbacks or default values that hide a data bug.
- AP is 3 per round (`warrior_adrenaline` +1). Momentum starts at 0 each fight, maximum 5 (§6.3).
- Fight-length targets (anti-goal guard): normal fights 3–5 rounds, set pieces 6–10 rounds.
- The combat screen uses vanilla CSS in `style.css` with custom properties (prefix `--tc-`). Add no new Tailwind classes.
- New player-facing labels go through `tToken(key)` with new keys in `data/theme.js`. Story text lives in `data/` files.
- Every number in this plan is a starting value for tuning. Keep the names; numbers may change during tuning.
- Never delete a file without the owner's explicit OK (house rule).
- **Do not commit.** The owner handles commits; never commit to `master`. Each task ends at a checkpoint where the owner may commit, using the suggested message.
- Run the suite with `node node_modules/jest/bin/jest.js` (`npm test` fails to find jest in some shells). A task is done only when the **full suite** passes.
- Track progress in `task.md` beside this plan (owner's rule): one line per task, ticked when its checkpoint passes.

## Review Focus

1. **Saving mid-fight, then loading.** A save made during a fight resumes on the same round with the same intents. An old save made mid-fight (it has `enemy`, not `combat`) loads into exploring, with the fight dropped and a log line. → Task 17, `saveload` tests.
2. **The fight ends outside a normal attack.** A grenade or Whirlwind kills the last enemy, a DoT tick kills at round start, or Magma's death blast kills the player in the same step. Win/lose is checked after every action and every tick. **If the player is at 0 HP, it is a loss, even if the last enemy died in the same step.** → Task 10.
3. **The companion goes down, or is absent, while intents target it.** At execution, those intents hit the player and never throw. → Task 10.
4. **Pending choices and end of turn.** While a surrender or offer choice is open, every action is disabled and the engine throws if one is sent. End Turn is always enabled in the player phase, even with leftover AP or no affordable action. → Tasks 11 and 15.
5. **A second fight starting while one is active.** Examples: a quest choice's `triggerCombat` firing during a fight, or an exploration offer arriving mid-fight. `startEncounter` throws and `state.combat` is unchanged. → Task 14.

## Shared shapes

Several tasks rely on these shapes. Field names are fixed. Everything in `state.combat` must be JSON-safe (it is saved).

**Context** (built by the controller in Task 14; consumed read-only by the engine):

```js
{
  role, level,                                  // 'Warrior' | 'Rogue' | 'Scientist'
  attributes: { strength, agility, intelligence, charisma },   // via getEffectiveAttribute
  player: { hp, maxHp, attack, defense, maxAp, critChance, critMultiplierBonus, evasion, damageReduction, damageType },
  passives: { healOnKill, healMultiplier, opportunistDmg, plasmaDmgMultiplier, staggerMultiplier, turnRegen,
              emergencyHeal, glitchImmunity, energySiphon, fleetingShadow, maxMomentumBonus, startMomentum },
  skills: [], specs: [],                        // unlocked ids
  cybernetics: { reflexBoosters, targetingMatrix, targetLock, neuralOverdrive, naniteShielding, overcharge },  // booleans
  instability, difficulty: { enemyHpModifier, enemyDmgModifier }, hazardLevel,
  environment: null | 'High Gravity' | 'Solar Radiation' | 'Vacuum', oxygen: null | number,
  scannerLevel, standing: { federation, corsairs, syndicate },
  companion: null | { id, name, level, abilityValue, combat },   // combat = data/companions.js combat block
  inventory: { [itemName]: count },             // combat-usable consumables only
  data: { enemies, bosses, items }
}
```

**Combat state** (`state.combat`): the spec's §5.2 shape, plus the fields below.
- Top level: `waves` (string[][]), `waveIndex`, `ambushed`, `faction`, `defeated` ([{ name, rewardXp, drops, isBoss, surrendered }]), `script` ({ beats, environment, phaseLines, offer, surrender }, copied from the encounter definition), `firedBeats`, `usedEnvironment`, `oxygen`, and `log` (string[], written only by the controller).
- `player` adds: `roundFlags: { assist, readDefense, siphon, freeAction }`, `targetLockStacks`, `apBonusNextRound`, `emergencyUsed`.
- Each enemy adds: `moves`, `pattern`, `patternIndex`, `charge` (null | { moveId, roundsLeft }), `phaseIndex`, `resistances`, `evasion`, `onDeath`, `surrender`, `surrenderOffered`, `hiddenIntent`, `rewardXp`, `drops`, `defeated`, `surrendered`.
- `companion` adds: `behavior`, `abilities`.

**Intent:** `{ moveId, kind, target: { side: 'player'|'companion'|'enemy', uid? }, label, preview: { damage?, hits?, heal?, drain? }, chargeLeft? }`.

**Event:** `{ type, ...fields }`. The set of types is closed: `hit, miss, evade, block, break, interrupt, status, heal, momentum, charge, intent, defeated, surrender, line, roll, phase, wave, oxygen, itemUsed, companionDowned, saved, glitch, choice, win, lose`. Each type has one formatter in Task 14. A new type needs a formatter.

## File map

| File | Responsibility | Task |
|---|---|---|
| `tests/helpers/rng.js` | `sequenceRng`, `seededRng` for deterministic tests | 1 |
| `systems/combat/damage.js` | Damage formulas, crits, resistances, combos | 1 |
| `systems/combat/statuses.js` | Statuses, ticks, Break gauge, stun/delay | 2 |
| `systems/combat/intents.js` | Intent choice, targeting, previews, visibility | 3 |
| `data/enemies.js` | + `role, moves, pattern, resistances, evasion, onDeath, surrender, hiddenIntent`; new support and ambush enemies | 4 |
| `systems/combat/momentum.js` | Momentum gains, caps, costs | 5 |
| `data/class-kits.js` | `CLASS_KITS`, `COMBAT_ACTIONS` | 5 |
| `systems/combat/actions.js` | Player actions: availability and resolution | 6, 7 |
| `systems/combat/companion-ai.js` | Companion unit, behaviour, orders | 8 |
| `data/companions.js` | + `combat` block per companion | 8 |
| `systems/combat/encounter.js` | Scaling, group budget, waves, initial state | 9 |
| `systems/combat/situation.js` | Random-encounter avoid options and rolls | 9 |
| `systems/combat/engine.js` | Public API, round orchestration, story hooks | 10, 11 |
| `tools/combat-balance-lib.js`, `tools/combat-balance.js` | Seeded policy simulation | 12 |
| `data/encounters.js` | `ENCOUNTERS`, `RANDOM_GROUPS` | 13, 17, 18 |
| `systems/combat-controller.js`, `systems/combat-log.js` | Context, outcomes, side effects, event text | 14 |
| `systems/ui/combat-ui.js` | Render + dispatch | 15 |
| `systems/quests.js` | Encounter steps, `encounterBefore`, `triggerCombat.encounter` | 16, 17 |
| `game.js`, `index.html`, `systems/{events,derelict,locations,inventory,saveload,equipment,exploration}.js` | The switch | 17 |
| `data/quests.js` | Story conversion | 17, 18 |
| `tools/story-xp-lib.js`, `tools/story-xp.js` | Story XP pacing report | 19 |

---

## Phase A: Engine (pure)

### Task 1: Test RNG helpers, damage formulas, weapon damage types

**Files:**
- Create: `tests/helpers/rng.js`, `systems/combat/damage.js`, `tests/systems/combat/damage.test.js`
- Modify: `data/items.js`. Add `damageType` to the six weapons: Plasma Rifle, Enhanced Plasma Rifle and Photon Cannon → `"Plasma"`; Laser Blade → `"Thermal"`; Cryo Pistol → `"Cryo"`; Acid Injector → `"Corrosive"`.
- Modify if needed: `systems/rarity.js`, so that `registerRarityItem` copies every base field, including `damageType`.

**Interfaces:**
- Produces:
  - `sequenceRng(values: number[]): () => number`. Returns the values in order and throws `Error('sequenceRng exhausted')` when it runs out.
  - `seededRng(seed: number): () => number` (mulberry32).
  - `effectiveEnemyDefense(enemy) -> number`
  - `playerHitDamage({ attack, enemy, damageType, multiplier = 1, crit = { isCrit: false, multiplier: 2 }, passives }) -> { amount, consumed: string[], events }`
  - `enemyHitDamage({ attack, multiplier = 1, defense, blocking = false, damageReduction = 0 }) -> number`
  - `itemHitDamage({ value, enemy, damageType }) -> number`
  - `rollCrit({ chance, guaranteed = false, multiplierBonus = 0 }, rng) -> { isCrit, multiplier }`
  - `weaponDamageType(items, weaponName | null) -> string`

- [ ] **Step 1: Write the failing tests** (`/** @jest-environment node */`)

```js
test('effectiveEnemyDefense subtracts 5 for melted and the strongest defenseBreak, floored at 0', () => {
  const e = { defense: 12, statuses: [{ type: 'melted' }, { type: 'defenseBreak', value: 3 }, { type: 'defenseBreak', value: 6 }] };
  expect(effectiveEnemyDefense(e)).toBe(1);
  expect(effectiveEnemyDefense({ defense: 4, statuses: [{ type: 'melted' }, { type: 'defenseBreak', value: 6 }] })).toBe(0);
});
test('base hit is attack minus defense, minimum 1', ...)            // 20 vs 8 → 12; 5 vs 10 → 1
test('broken doubles damage', ...)                                   // attack 10, def 0, broken → 20
test('Physical on frozen shatters for 2x and consumes frozen', ...)  // amount 20, consumed ['frozen'], events [{type:'status', ...shatter}]
test('resistances multiply by damage type', ...)                     // {Thermal:0.5, Cryo:1.5}: Thermal 20 → 10, Cryo 20 → 30
test('opportunist vs poisoned/stunned and plasma multiplier apply', ...)  // 0.20 and 0.20 → floor steps as the old engine
test('guard status halves damage', ...)
test('crit multiplier applies last', ...)                            // attack 10, def 0, broken, crit 2.5 → 50
test('enemyHitDamage: min 15% of attack, block halves (min 1), reduction after block', () => {
  expect(enemyHitDamage({ attack: 20, defense: 30 })).toBe(3);
  expect(enemyHitDamage({ attack: 20, defense: 5 })).toBe(15);
  expect(enemyHitDamage({ attack: 20, defense: 5, blocking: true })).toBe(7);
  expect(enemyHitDamage({ attack: 20, defense: 5, damageReduction: 0.1 })).toBe(13);
  expect(enemyHitDamage({ attack: 20, multiplier: 2, defense: 5 })).toBe(35);
});
test('weaponDamageType reads damageType; Physical with no weapon; throws for an unknown weapon', () => {
  expect(weaponDamageType(items, 'Laser Blade')).toBe('Thermal');
  expect(weaponDamageType(items, null)).toBe('Physical');
  expect(() => weaponDamageType(items, 'Nope')).toThrow();
});
test('rarity copies keep damageType', () => {
  const name = registerRarityItem('Laser Blade', 'Epic');
  expect(items[name].damageType).toBe('Thermal');
});
test('functions do not mutate inputs', ...)                         // deep-freeze inputs; no throw
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat/damage.test.js`. Expected: FAIL, "Cannot find module '../../../systems/combat/damage.js'".
- [ ] **Step 3: Implement `damage.js` and the item fields.** Use the old engine's order and flooring (`systems/combat.js` `calculateDamageAndApplyCombos`): `base × multiplier` → broken → shatter → opportunist → plasma → resistances → guard → crit. Resistances replace the hardcoded Ashen Hulk branch.
- [ ] **Step 4: Run it and confirm it passes.** Run the same command. Expected: PASS.
- [ ] **Step 5: Checkpoint.** Run the full suite (all green), then stop for the owner. Suggested message: `feat(combat): add pure damage module and weapon damage types`.

### Task 2: Statuses, ticks, Break gauge

**Files:** Create `systems/combat/statuses.js`, `tests/systems/combat/statuses.test.js`.

**Interfaces:**
- Consumes: none.
- Produces (every function returns new objects):
  - `hasStatus(unit, type) -> boolean`
  - `addStatus(unit, status) -> unit`: no-op if that type is already present.
  - `removeStatus(unit, type) -> unit`
  - `tickUnit(unit) -> { unit, events }`: DoT and regen first, then durations decrement, then expiries.
  - `dealStagger(enemy, amount, staggerMultiplier) -> { enemy, broke, interrupted }`
  - `applyStun(enemy) -> { enemy, interrupted }`
  - `applyDelay(enemy) -> enemy`
- DoT types: `burn` and `burning` (`damage`), `poison` (`damage`). Regen: `regen` (`heal`).
- On break: add `broken {duration:2}` and `stunned {duration:1}`, set `charge = null`, and replace the intent with `{ kind: 'stunned', label: 'Stunned' }`.
- When `broken` expires: `breakCurrent = breakMax` and a `break` event with `recovered: true`.
- `applyDelay` adds `delayed {duration:1}`. The intent and the charge countdown are kept.

- [ ] **Step 1: Write the failing tests**

```js
test('addStatus ignores a second status of the same type', ...)
test('DoT damages before decrementing: burning 8 ticks three times then expires', () => {
  let u = { hp: 100, maxHp: 100, statuses: [{ type: 'burning', damage: 8, duration: 3 }] };
  for (const hp of [92, 84, 76]) { u = tickUnit(u).unit; expect(u.hp).toBe(hp); }
  expect(u.statuses).toEqual([]);
});
test('burn and burning tick the same', ...)
test('dealStagger: multiplier scales, break at 0 applies broken(2)+stunned(1), clears the charge, reports interrupt', () => {
  const e = { breakMax: 50, breakCurrent: 30, statuses: [], charge: { moveId: 'slam', roundsLeft: 1 }, intent: {} };
  const r = dealStagger(e, 25, 0.2);
  expect(r.broke).toBe(true); expect(r.interrupted).toBe(true); expect(r.enemy.charge).toBeNull();
  expect(r.enemy.statuses).toEqual(expect.arrayContaining([{ type: 'broken', duration: 2 }, { type: 'stunned', duration: 1 }]));
});
test('no stagger while broken', ...)
test('Broken lasts through the next round, then the gauge refills', ...)   // tick → broken(1), no stunned; tick → none, breakCurrent === breakMax
test('applyStun cancels intent and charge; applyDelay keeps both', ...)
test('does not mutate input', ...)
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat/statuses.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `statuses.js`** to the interface above.
- [ ] **Step 4: Run it and confirm it passes.** Expected: PASS.
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(combat): add status and break gauge module`.

### Task 3: Intents

**Files:** Create `systems/combat/intents.js`, `tests/systems/combat/intents.test.js`.

**Interfaces:**
- Consumes: `enemyHitDamage` (Task 1), `hasStatus` (Task 2).
- Produces:
  - `MOVE_KINDS = ['attack','multi','heavy','support','debuff','guard']`
  - `TARGET_RULES = ['player','companion','weakest','allyLowestHp','self']`
  - `resolveTarget(rule, combat, enemyUid) -> { side, uid? }`
  - `chooseIntent(enemy, combat, context, rng) -> enemy`: returns the updated enemy, with `intent`, `patternIndex` and `charge` set.
  - `previewIntent(intent, enemy, combat, context) -> Intent`
  - `visibleIntent(enemy, combat, context) -> Intent | { hidden: true, label: '???' }`
  - `isTelegraphed(enemy, combat, context) -> boolean`
- **Move shape** (in data):

  ```js
  { id, kind, label, multiplier?, hits?, chargeRounds?, target, weight?,
    when?: { allyHpBelow?: number, selfHpBelow?: number },
    effect?: { heal?, defenseBoost?, duration?, momentumDrain?, apDrain?, freeze?, stripDefenseBoost?, damageReduction?, applyStatus? } }
  ```
  `heal` is a fraction of the target's maxHp.
- **Rules:**
  - A move with `when` whose condition holds is chosen first. Otherwise: `pattern: 'sequence'` cycles through moves without `when`, using `patternIndex`; `'weighted'` (the default) picks by cumulative weight against `rng()`.
  - `weakest` picks the lower current HP between the player and a non-downed companion; a tie goes to the player.
  - `companion` falls back to the player if the companion is absent or downed.
  - In Vanguard stance, `weakest` and `companion` resolve to the player.
  - Preview damage uses the target's current defense, including `defenseBoost` statuses and stance, without Block.
  - A `heavy` move sets `charge = { moveId, roundsLeft: chargeRounds }` and `intent.chargeLeft`.
  - The intent is hidden when the enemy's (or its current boss phase's) `hiddenIntent` is true, unless `context.scannerLevel >= 2` or `context.role === 'Scientist'`.

- [ ] **Step 1: Write the failing tests**

```js
test('a when-move is chosen when its condition holds', ...)          // repair when an ally is < 50%
test('weighted pick by cumulative weight', () => {                    // weights [3,1]: rng .74 → first, .76 → second
});
test('sequence cycles', ...)                                          // indices 0,1,2,0
test('weakest: lower HP of player/companion, tie → player; downed or absent companion → player', ...)
test('Vanguard retargets weakest and companion to the player', ...)
test('preview damage uses current defense, not Block', () => {        // atk 20 vs def 5 → 15; heavy x2 → 35; multi 3 x 0.45 → {damage:4, hits:3}
});
test('heavy sets chargeLeft from chargeRounds', ...)
test('hidden intents show ??? unless scanner >= 2 or Scientist', ...)
test('unknown target rule or move kind throws', ...)
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat/intents.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `intents.js`.**
- [ ] **Step 4: Run it and confirm it passes.**
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(combat): add enemy intents module`.

### Task 4: Enemy move data, new enemies

**Files:** Modify `data/enemies.js`. Create `tests/data/enemy_moves.test.js` (`@jest-environment node`).

**Interfaces:**
- Consumes: `MOVE_KINDS`, `TARGET_RULES` (Task 3).
- Produces:
  - Every enemy and boss gets `role` (`'brute'|'striker'|'support'|'controller'`; bosses `'boss'`), non-empty `moves`, and optionally `pattern`.
  - Quirks become data: `resistances`, `evasion`, `onDeath`, `surrender`, `hiddenIntent`.
  - Keep `specialAttacks` and the existing fields: the old engine still reads them until Task 20.

**Quirks to convert (values copied from `systems/combat.js`):**

| Enemy | Data |
|---|---|
| Ashen Hulk | `resistances: { Thermal: 0.5, Plasma: 0.5, Cryo: 1.5 }` |
| Eldritch Shade | `evasion: { Physical: 0.9 }` |
| Magma Elemental | `onDeath: { damage: 15, target: 'player', applyStatus: { type: 'burn', damage: 8, duration: 2 } }` (Block halves) |
| Cryo Drake | move `freezing_bite`: attack ×1.5, `effect.applyStatus: { type: 'frozen', duration: 1 }`, weight 1 |
| Frost parasite | debuff move with `effect: { apDrain: 1 }` |
| Security Sentinel | debuff move with `effect: { momentumDrain: 2, stripDefenseBoost: 10 }` |
| Each boss | its `specialAttacks` entry becomes a `heavy` move with the same multiplier, `chargeRounds: 1` |
| Void Stalker Alpha | its phase 0 gets `hiddenIntent: true` (the "Cloaked" phase) |

`surrender: true` goes on Void Corsair Reaver, Void Corsair Raider and every new human enemy.

**New enemies (`locations: []`, so they never join the old engine's random pool):**

| Name | hp | atk | def | role | moves | drops |
|---|---|---|---|---|---|---|
| Repair Drone | 40 | 8 | 3 | support | repair (`support`, heal 0.2, `allyLowestHp`, `when.allyHpBelow 0.5`); zap (attack ×0.6) | Circuit Board, Scrap Metal |
| Corsair Gunner | 50 | 14 | 3 | striker | aimed shot (attack ×1.2, `weakest`); burst (`multi`, 3 × 0.45) | Energy Cell, Data Chip |
| Corsair Medic | 45 | 9 | 3 | support | patch (heal 0.2, `allyLowestHp`, when < 0.5); pistol (attack ×0.7) | Nano Stimpack, Bio-Gel |
| Federation Patrol Cruiser | 80 | 12 | 7 | brute | stats from `locations.js` `triggerTravelAmbush` | Circuit Board, Quantum Chip |
| Void Corsair Bounty Hunter | 90 | 16 | 5 | striker | stats from `triggerTravelAmbush` | Bounty Hunter Emblem |

- [ ] **Step 1: Write the failing data test**

```js
test.each(allTemplates)('%s has a role and valid moves', (name, t) => {
  expect(ROLES).toContain(t.role);
  expect(t.moves.length).toBeGreaterThan(0);
  for (const m of t.moves) {
    expect(MOVE_KINDS).toContain(m.kind); expect(TARGET_RULES).toContain(m.target);
    if (m.kind === 'heavy') expect(m.chargeRounds).toBeGreaterThanOrEqual(1);
    if (m.kind === 'multi') expect(m.hits).toBeGreaterThanOrEqual(2);
    if (['support','debuff','guard'].includes(m.kind)) expect(m.effect).toBeDefined();
  }
});
test('quirks are data', ...)            // the five rows above
test('new enemies exist with locations: []', ...)
test('every group needs a non-support enemy: at least one attack/multi/heavy move per template', ...)
```

- [ ] **Step 2: Run it and confirm it fails.** Run `node node_modules/jest/bin/jest.js tests/data/enemy_moves.test.js`. Expected: FAIL, e.g. "expected undefined to be in [...]".
- [ ] **Step 3: Add `role`, `moves`, `pattern` and quirk fields to every template, plus the new enemies.** Move lists beyond the table above are the builder's call: 2–3 moves each, at least one `heavy` on every brute and boss.
- [ ] **Step 4: Run it and confirm it passes.** Then run the full suite. The old engine ignores the new fields, so the existing combat tests must stay green.
- [ ] **Step 5: Checkpoint.** Suggested message: `feat(data): enemy move lists, quirks as data, support enemies`.

### Task 5: Momentum and class kits

**Files:** Create `systems/combat/momentum.js`, `data/class-kits.js`, `tests/systems/combat/momentum.test.js`, `tests/data/class_kits.test.js`.

**Interfaces:**
- Produces:
  - `MAX_MOMENTUM = 5`
  - `MOMENTUM_GAINS = { hit:1, interrupt:2, kill:2, assist:1, readDefense:1, vanguardBlock:1, berserkerCrit:1, siphon:1, fleetingShadow:1 }`
  - `ONCE_PER_ROUND = ['assist','readDefense','siphon']`
  - `maxMomentum(context, stance) -> number`: 5, +1 with `passives.maxMomentumBonus`, −1 in `'Support Overclock'`.
  - `startingMomentum(context) -> number`: `passives.startMomentum` (0 or 1).
  - `gainMomentum(player, source, context) -> { player, gained }`: capped; once-per-round sources are tracked in `player.roundFlags`.
  - `momentumCost(actionDef, context) -> number`: the Overcharge synergy subtracts 1 from any cost above 0, with a minimum of 1.
- `data/class-kits.js` exports:
  - `CLASS_KITS = { Warrior: ['sunder','power_strike'], Rogue: ['mark','assassinate'], Scientist: ['stasis','shield_boost'] }`
  - `COMBAT_ACTIONS`, keyed by id, with entries shaped as:

    ```js
    { label, icon, ap, momentum, target: 'enemy'|'allEnemies'|'ally'|'self', requires?: { skill } | { spec },
      damage?: { multiplier, guaranteedCrit?, damageType?: 'Plasma' }, stagger?, applyStatus?, allyStatus?,
      heal?: { amount, cleanse }, stun?: true, delay?: true, setup?: 'exposed'|'marked' }
    ```

**`COMBAT_ACTIONS` values (from §6.4; the stagger values are new):**

| id | ap | mom | target | effect | requires |
|---|---|---|---|---|---|
| sunder | 1 | 0 | enemy | `applyStatus {type:'exposed',duration:2}`, `setup:'exposed'` | — |
| power_strike | 2 | 3 | enemy | dmg ×1.5, stagger 40 | — |
| whirlwind | 2 | 4 | allEnemies | dmg ×1.0, stagger 25 | skill `warrior_whirlwind` |
| shield_wall | 1 | 2 | self | `allyStatus {type:'defenseBoost', value:8, duration:2}` to player and companion | skill `warrior_shield_wall` |
| mark | 1 | 0 | enemy | `applyStatus {type:'marked',duration:2}`, `setup:'marked'` | — |
| assassinate | 2 | 3 | enemy | dmg ×2.5, guaranteedCrit, stagger 20 | — |
| shadow_strike | 2 | 3 | enemy | dmg ×2, `applyStatus {type:'poison',damage:8,duration:3}`, stagger 20 | skill `rogue_shadowstrike` |
| smoke_bomb | 1 | 2 | self | `allyStatus {type:'evade', charges:1, duration:2}` to player and companion | skill `rogue_smoke_bomb` |
| stasis | 1 | 2 | enemy | `delay: true` | — |
| shield_boost | 2 | 2 | ally | `allyStatus {type:'defenseBoost', value:5, duration:3}` | — |
| overload | 2 | 4 | enemy | Plasma ×2, `applyStatus {type:'defenseBreak', value:'half', duration:2}` (half the enemy's defense, as the old engine), stagger 30 | skill `sci_overload` |
| nanite_repair | 1 | 3 | ally | `heal {amount:40, cleanse:true}` | skill `sci_nanite_repair` |
| acid_spray | 1 | 2 | enemy | Plasma ×1.5, `applyStatus {type:'melted',duration:3}`, stagger 15 | skill `sci_acid_spray` |
| overdrive_strikes | 2 | 3 | enemy | dmg ×1.8, stagger 40 | spec `spec_overdrive_strikes` |
| system_override | 2 | 4 | enemy | `stun: true` (bosses: delay) | spec `spec_system_override` |

- [ ] **Step 1: Write the failing tests**

```js
// momentum.test.js
test('gains cap at max', ...)                     // momentum 4 + kill(2) → 5, gained 1
test('assist/readDefense/siphon count once per round', ...)
test('max: 5, 6 with energymatrix, 4 in Support Overclock', ...)
test('starting momentum 1 with energymatrix, else 0', ...)
test('Overcharge: 3→2, 1→1, 0→0', ...)
// class_kits.test.js
test('every kit id exists in COMBAT_ACTIONS', ...)
test('every requires.skill is in SKILL_TREES; every requires.spec in SPECIALIZATION_TREES', ...)
test('setups cost no Momentum except stasis', ...)
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat/momentum.test.js tests/data/class_kits.test.js`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement both files.**
- [ ] **Step 4: Run them and confirm they pass.**
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(combat): momentum rules and class kit data`.

### Task 6: Player actions, part 1: basic actions, stances, items, availability

**Files:** Create `systems/combat/actions.js`, `tests/systems/combat/actions_basic.test.js`.

**Interfaces:**
- Consumes: Tasks 1, 2, 3 and 5.
- Produces:
  - `class CombatActionError extends Error`
  - `getAvailableActions(combat, context) -> [{ id, label, icon, ap, momentum, target, enabled, reason }]`. `reason` is a short string when the action is disabled. The list is empty while `pendingChoice` is set or the phase isn't `'player'`.
  - `applyAction(combat, { id, targetUid?, ally? }, context, rng) -> { combat, events }`. Throws `CombatActionError` when: AP or Momentum is short, the target is missing or defeated, the id is unknown, a `pendingChoice` is open, or the phase isn't `'player'`.
  - `setTarget(combat, uid) -> combat`: throws if `uid` is not a living enemy.
- Action ids: `attack`, `block`, `dodge`, `stance:<Name>`, `item:<itemName>`, `order:<abilityId>` (resolved in Task 8), and the kit ids (Task 7).
- Stances by role, as the old `selectStance`:

  ```js
  { Warrior: ['Vanguard','Berserker'], Rogue: ['Shadow','Skirmisher'], Scientist: ['Support Overclock','Disruption'] }
  ```
- Item `effect: 'heal'` heals `floor(value × (1 + passives.healMultiplier))` on the player (or the companion with `ally: 'companion'`).
- Item `effect: 'damage'` deals `itemHitDamage` plus the item's `stagger`. Add `target: 'allEnemies'` to Frag Grenade and `stun: true` to EMP Grenade in `data/items.js`.
- Every successful item use emits `itemUsed`.

**Values:**
- Attack:
  - 1 AP (+1 in High Gravity). Damage = `playerHitDamage` with the weapon type and `rollCrit`: chance `context.player.critChance`, multiplier 2 + `critMultiplierBonus`.
  - +1 Momentum on a hit. Stagger 10 (20 in Berserker).
  - Shadow stance makes it a guaranteed crit, then returns the stance to Neutral.
  - Disruption applies one random elemental status: `burning` / `frozen` / `electrified` / `melted`.
  - Weapon elements apply as the old `applyAttackStatusEffects` (Thermal 50% burning, Cryo 50% frozen, Plasma 30% electrified or a Shock combo, Corrosive 50% melted).
  - An enemy with `evasion[type]` makes the attack miss on `rng() < value`, with no Momentum.
- Block: 1 AP, adds `blocking {duration:1}`.
- Dodge: 1 AP (+1 in High Gravity), adds `evade {charges:1, duration:1}`.
- Block and Dodge are unavailable in Shadow stance.
- Stance: 1 AP. Picking the current stance returns to `'Neutral'`. Skirmisher: the first Item or Order each round costs 0 AP (`roundFlags.freeAction`).
- A kill sets `defeated: true`, earns +2 Momentum, and runs the enemy's `onDeath` (Block halves it).

- [ ] **Step 1: Write the failing tests**

```js
test('Attack: 1 AP (2 in High Gravity), +1 Momentum on hit, 10 stagger (20 Berserker)', ...)
test('Block adds blocking; Dodge adds evade(1); Dodge costs 2 in High Gravity', ...)
test('Shadow: next attack crits then returns to Neutral; Block/Dodge unavailable', ...)
test('Disruption applies a random elemental status', ...)
test('Eldritch evasion: Physical misses on rng < 0.9, no Momentum', ...)
test('stance costs 1 AP; same stance → Neutral', ...)
test('Skirmisher: first Item each round costs 0 AP, second costs 1', ...)
test('heal item heals value × (1 + healMultiplier) and emits itemUsed', ...)
test('Frag hits all living enemies for 30 + 50 stagger; EMP 10 Plasma, 80 stagger, Electrified, stun', ...)
test('kill → defeated, +2 Momentum, Magma onDeath damages the player (halved when blocking)', ...)
test('invalid actions throw CombatActionError', ...)    // no AP, dead target, unknown id, pendingChoice set, phase 'enemy'
test('getAvailableActions is empty while a pendingChoice is open', ...)
test('setTarget rejects a defeated enemy', ...)
test('does not mutate input combat', ...)
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat/actions_basic.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the functions above in `actions.js`.** Kit ids throw `CombatActionError('not implemented')` until Task 7.
- [ ] **Step 4: Run it and confirm it passes.**
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(combat): basic player actions, stances, items`.

### Task 7: Player actions, part 2: class kits, setups, mapped passives

**Files:** Modify `systems/combat/actions.js`. Create `tests/systems/combat/actions_kits.test.js`.

**Interfaces:**
- Consumes: `CLASS_KITS`, `COMBAT_ACTIONS`, `momentumCost` (Task 5).
- Produces: kit ids resolved in `applyAction`, and listed in `getAvailableActions` according to class, skill and spec.

**Rules:**
- **Specials:** an action with `momentum > 0`.
  - Exposed on the target: the special deals 3× its stagger, and Exposed is consumed.
  - Marked on the target: the special deals ×1.5 damage, and Marked is consumed.
  - A stun or a break on a charging enemy earns `interrupt` (+2).
- **Damage passives:**
  - Berserker: a crit earns `berserkerCrit` (+1).
  - Energy Siphon (`passives.energySiphon`): the first basic attack each round earns `siphon` (+1).
  - Target Lock (`cybernetics.targetLock`, in Berserker): each non-crit basic attack adds `targetLockStacks`; crit chance is +0.20 per stack; a crit resets the stacks.
- **Ally heals:**
  - Nanite Repair heals `floor(40 × (1 + healMultiplier))`; `cleanse` removes `burn`, `burning`, `poison`, `frozen`, `apDrained` and `defenseBreak`.
  - Nanite Shielding (`cybernetics.naniteShielding`): when the companion heals the player, the player also gets `defenseBoost +6` for 2 rounds (applied in Task 8).
- **Neural Overdrive:** after any kit action, `rng() < 0.2` gives +1 AP (as the old `checkNeuralOverdrive`, now applied to every kit action).
- **System Override:** on an enemy with `isBoss`, it applies `applyDelay` instead of the stun.

- [ ] **Step 1: Write the failing tests**

```js
test('kits by class; skill/spec gating hides actions', ...)          // Warrior without warrior_whirlwind → no whirlwind
test('Power Strike disabled at 2 Momentum ("Needs 3 Momentum"), enabled at 3; 2 AP, −3 Momentum, ×1.5, 40 stagger', ...)
test('Power Strike is never available as the first action of a fight', ...)   // momentum 0
test('Sunder then Power Strike: 120 stagger, Exposed consumed', ...)
test('Mark then Assassinate: ×2.5 ×1.5, guaranteed crit, Marked consumed', ...)
test('Stasis delays; a charge keeps its countdown', ...)
test('Whirlwind hits every living enemy', ...)
test('Shield Wall buffs player and companion; Smoke Bomb gives both an evade charge for 2 rounds', ...)
test('Nanite Repair heals 40 × (1 + healMultiplier) and cleanses', ...)
test('System Override stuns (interrupt +2 when charging); delays a boss', ...)
test('Overload applies defenseBreak of half the enemy defense', ...)
test('Berserker crit +1 Momentum; Energy Siphon +1 on first basic attack per round only', ...)
test('Target Lock stacks on non-crits, resets on crit', ...)
test('Neural Overdrive refunds 1 AP on rng < 0.2 after a kit action', ...)
test('Overcharge lowers special cost by 1 (min 1)', ...)
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat/actions_kits.test.js`. Expected: FAIL, "not implemented".
- [ ] **Step 3: Implement kit resolution** by interpreting the `COMBAT_ACTIONS` effect fields. No per-id branches except `system_override`'s boss rule.
- [ ] **Step 4: Run it and confirm it passes.**
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(combat): class kits, setups and mapped passives`.

### Task 8: Companion on the field

**Files:** Create `systems/combat/companion-ai.js`, `tests/systems/combat/companion_ai.test.js`. Modify `data/companions.js` (add a `combat` block), `systems/combat/actions.js` (resolve `order:`).

**Interfaces:**
- Consumes: `context.companion = { id, name, level, abilityValue, combat }`. `abilityValue` is `getCompanionAbilityValue(id, level)`: Vance 5/8/12 DEF, Lyra 25/45/70 HP, Apex 20/35/55 damage.
- Produces:
  - `createCompanionUnit(context) -> companion | null`
  - `chooseCompanionIntent(combat, context) -> Intent`
  - `applyCompanionTurn(combat, context, rng) -> { combat, events }`
  - `companionOrderOptions(combat, context) -> [{ id: 'order:<ability>', label, target }]`
- Data (`data/companions.js`), with arrays indexed by level − 1:

  ```js
  vance: { combat: { hp: [70, 90, 110], defense: [6, 8, 10], attack: [10, 13, 16], behavior: 'guard',   abilities: ['taunt','shield','strike'] } },
  lyra:  { combat: { hp: [55, 70, 85],  defense: [3, 4, 5],  attack: [7, 9, 11],   behavior: 'medic',   abilities: ['heal','cleanse','strike'] } },
  apex:  { combat: { hp: [60, 75, 90],  defense: [4, 5, 6],  attack: [12, 15, 18], behavior: 'striker', abilities: ['precision_shot','strike'] } },
  ```

**Behaviour, checked in order (§6.6):**
- **guard (Vance):**
  1. If an enemy intent targets the player with preview damage ≥ 25% of the player's current HP, or is a `heavy` aimed at the player → `taunt` that enemy. Its intent target becomes the companion.
  2. Else, if the player has no `defenseBoost` → `shield` the player (`defenseBoost` = abilityValue, 2 rounds).
  3. Else → `strike` the player's target.
- **medic (Lyra):**
  1. If the lowest-HP ally is below 60% → `heal` it for abilityValue.
  2. Else, if an ally has a cleansable status → `cleanse`.
  3. Else → `strike`.
- **striker (Apex):** `precision_shot` the first living enemy with `role: 'support'`; otherwise the living enemy with the lowest HP. Flat abilityValue damage that ignores defense, plus 15 stagger.
- **strike:** `max(1, attack − effectiveEnemyDefense)`, 10 stagger.

**Other rules:**
- The companion's damage to the player's current target earns `assist` (+1, once per round).
- The intent is recomputed after every player action unless `order` is set. An `order:<ability>` (1 AP; free under the Skirmisher free action) sets `companion.order = { abilityId, target }`, which is used and then cleared on its next turn.
- At 0 HP the companion is `downed: true`, emits `companionDowned`, and never acts again this fight.
- The companion starts every fight at full HP. *Plan call: the spec's "back afterwards at 1 HP" would need persistent companion HP; the downed penalty is the −5 trust, applied by the controller.*

- [ ] **Step 1: Write the failing tests:** one per behaviour rule above, plus:

```js
test('order overrides the next companion action, then clears', ...)
test('assist Momentum once per round when the companion damages the player target', ...)
test('downed companion: companionDowned event, no further turns', ...)
test('Nanite Shielding: Lyra heal on player adds defenseBoost +6 for 2 rounds', ...)
test('no companion record → createCompanionUnit returns null and no order options', ...)
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat/companion_ai.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the companion module, the data block and `order:` resolution in `actions.js`.
- [ ] **Step 4: Run it and confirm it passes.**
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(combat): companion fights on the field`.

### Task 9: Encounter setup and random-encounter avoidance

**Files:** Create `systems/combat/encounter.js`, `systems/combat/situation.js`, `tests/systems/combat/encounter.test.js`, `tests/systems/combat/situation.test.js`.

**Interfaces:**
- Consumes: `chooseIntent` (Task 3), `createCompanionUnit` (Task 8), `startingMomentum` / `maxMomentum` (Task 5).
- Produces:
  - `GROUP_BUDGET = 1.45`, `BOSS_ADD_SCALE = 0.6`
  - `scaleEnemy(template, context, rng)` and `scaleBoss(template, context, rng)`. These copy the old `scaleEnemy`/`scaleBoss` formulas in `systems/combat.js`, including the HP variance draws from `rng`.
  - `buildWave(names, context, rng) -> enemies[]`
  - `createCombatState(encounterDef, context, rng) -> combat`
  - `getSituationOptions(group, { standing, credits, level, hazardLevel }) -> [{ id, label, roll?: { attribute, dc }, cost?, enabled }]`
  - `resolveSituation(optionId, group, context, rng) -> { result: 'fight'|'ambushed'|'avoided', roll?, cost? }`
  - `avoidXp(group, context, rng) -> number`
- **Encounter definition** (the data shape for Tasks 13 and 18):

  ```js
  { title, briefing?, enemies?: string[], waves?: string[][], faction?, intro?: { speaker, text }, beats?, environment?,
    surrender?, phaseLines?, offer?, onWin?: { setFlags?, incFlags?, reputation? },
    onLose?: { text, speaker?, setFlags?, incFlags?, reputation? } }
  ```
  Exactly one of `enemies` or `waves`.

**Rules:**
- **Names:** look up in `context.data.enemies`, then `context.data.bosses`. Unknown → throw.
- **Group budget:** in a wave of n > 1 enemies without a boss, multiply each enemy's hp and attack by `sqrt(GROUP_BUDGET / n)`, floored. Adds alongside a boss are multiplied by `BOSS_ADD_SCALE`. `breakMax` is recomputed from the new hp (×0.5; bosses ×0.6).
- **Rewards:** `rewardXp = floor(attack × 2 + defense × 3)` from the spawn stats, ×3 for bosses.
- **Unit ids:** `e1`, `e2`, … in spawn order, continuing across waves.
- **Initial state:**
  - Round 1.
  - Phase `'enemy'` if `encounterDef.ambushed`, else `'player'`.
  - Player AP = `maxAp`, +1 when `cybernetics.reflexBoosters` and `rng() < 0.35`.
  - Momentum = `startingMomentum`.
  - `targetUid` = the first enemy.
  - Every enemy has an intent.
  - `script` is copied from the definition (`beats`, `environment`, `phaseLines`, `offer`, `surrender`; missing ones become empty). `faction` is copied too (null when absent).
- **Situation options:**

  | Option | When offered | Check or cost |
  |---|---|---|
  | `fight` | always | — |
  | `sneak` | always | agility vs DC `10 + hazardLevel` |
  | `talk` | the group's `faction` is not null | charisma vs DC 12 *(DC is a plan call)* |
  | `pay` | faction is `corsairs` or `syndicate` | `20 × level` credits; disabled if the player has fewer |
  | `wave` | standing with the faction ≥ 30 | free pass |

  Standing ≤ −30 removes `talk` and `pay`.
- **Rolls:** `d20 = floor(rng() × 20) + 1`, plus `floor(attribute / 2)`, compared with the DC. This is the existing quest-roll formula. A failed roll → `'ambushed'`.
- `avoidXp` = 50% of the group's summed `rewardXp` at the player's level.

- [ ] **Step 1: Write the failing tests**

```js
test('level 1, hazard 1, difficulty 1, variance rng 0.5 → template stats', ...)
test('scaleEnemy level 3 hp × 1.56; scaleBoss level 3 hp × 1.30', ...)
test('group of 3: sum(hp × attack) within [1.3, 1.6] × one scaled enemy', ...)
test('boss adds are scaled by 0.6', ...)
test('uids unique across waves; rewardXp from spawn stats, ×3 boss', ...)
test('initial state: intents chosen, momentum, reflex boosters +1 AP on rng < .35, ambushed → phase enemy', ...)
test('unknown enemy name throws; both enemies and waves throws', ...)
// situation.test.js
test('monsters (faction null): fight and sneak only', ...)
test('corsairs: talk and pay; federation: talk, no pay', ...)
test('standing ≥ 30 adds wave; ≤ −30 removes talk and pay', ...)
test('pay disabled when credits < 20 × level', ...)
test('rolls: d20 + floor(attr/2) vs DC; fail → ambushed', ...)
test('avoidXp is 50% of group rewardXp', ...)
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat/encounter.test.js tests/systems/combat/situation.test.js`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement both modules.**
- [ ] **Step 4: Run them and confirm they pass.**
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(combat): encounter setup, group budget, avoid options`.

### Task 10: Engine, the round loop

**Files:** Create `systems/combat/engine.js`, `tests/systems/combat/engine_rounds.test.js`.

**Interfaces:**
- Consumes: Tasks 1–9.
- Produces (the public API; every function returns `{ combat, events }`):
  - `createCombat(encounterDef, context, rng)`
  - `applyPlayerAction(combat, action, context, rng)`: `applyAction`, then the post-step checks.
  - `endPlayerTurn(combat, context, rng)`: companion phase, enemy phase, round end, next round start.
  - `setTarget(combat, uid)`, re-exported from Task 6.
  - `resolveChoice(combat, choiceId, context, rng)`: Task 11.
- **Outcome**, set when the fight ends:

  ```js
  combat.outcome = { type: 'win'|'lose', defeated, companionDowned, companionSaved, flags: { setFlags, incFlags, reputation } }
  ```
  `combat.phase = 'ended'`.

**Enemy phase.** Each living enemy acts left to right, carrying out its intent:
- **Skip:** `stunned` → skips; the intent was already cancelled. `delayed` → skips; the intent and charge are kept.
- **heavy:** with `charge.roundsLeft > 0`, decrement and emit `charge`; at 0, fire it.
- **attack / multi:** each hit aimed at a unit goes through, in order:
  1. An `evade` charge negates the hit and uses one charge. A multi's remaining hits land.
  2. Passive evasion: `rng() < context.player.evasion` (the player only).
  3. Damage = `enemyHitDamage`, with the defense including `defenseBoost` statuses, Vanguard +5 and Berserker −3, `blocking`, and `context.player.damageReduction`.
- **Read-defense:** when a hit aimed at the player is negated by a Dodge-sourced evade, or reduced by Block, and the enemy `isTelegraphed` → `readDefense` (+1, once per round). Vanguard adds `vanguardBlock` (+1) when that defense is a Block.
- **Fleeting Shadow:** a Dodge negation also earns `fleetingShadow` (+1) and `apBonusNextRound += 1`.
- **support / debuff / guard:** apply `effect`. `momentumDrain` subtracts (floor 0); `apDrain` → `apDrained {value, duration:1}`; `freeze` → `frozen {duration:1}`; `stripDefenseBoost` lowers the player's `defenseBoost` value (removing it at 0); `guard` → self `guard {duration:1}`.
- **Targets:** checked again at execution. A companion target that is downed or absent → the player (Review Focus 3).
- **Saved:** an intent that targeted the companion when shown but hits the player because of Vanguard, or is negated by a Smoke Bomb evade on the companion → `saved` (once per fight; `companionSaved: true`).
- After acting, the enemy picks its next intent.

**Round end:** Solar Radiation → −1 Momentum.

**Round start, in this order:**
1. DoT and regen for every unit; `turnRegen` heals the player.
2. AP = `maxAp` − 1 if `frozen` − `apDrained.value` (minimum 1) + 1 in Support Overclock + `apBonusNextRound` (then reset). High Gravity changes costs, not AP.
3. Durations tick; Broken recovery.
4. `roundFlags` reset.
5. Instability glitch, as the old `processStatusEffects`: excess = instability − 15; chance excess × 0.05 → −1 AP and 10 damage, unless `glitchImmunity`.
6. Vacuum: `oxygen − 1`; at 0, 10% max HP damage each round.
7. Emergency Nanites: once per fight, below 20% HP → heal `emergencyHeal`.
8. The companion intent is recomputed.

**Post-step checks**, after every action, every enemy act and every tick:
- Player HP ≤ 0 → **lose**, even if every enemy is also down (Review Focus 2).
- Else, if every enemy in the current wave is defeated or surrendered: spawn the next wave (with intents; emit `wave`), or **win**.
- `healOnKill` is applied by the controller on a win, not here.

**Ambush:** if `phase === 'enemy'` at creation, `createCombat` runs one enemy phase and the round 2 start before returning.

- [ ] **Step 1: Write the failing tests** (seeded rng; small fixture encounters)

```js
test('companion then enemies left→right execute shown intents, then the next round starts', ...)
test('each enemy picks its next intent after acting', ...)
test('heavy with chargeRounds 1: shown, charges one enemy phase, fires the next; Broken before it fires cancels it and earns interrupt +2', ...)
test('Block halves every hit aimed at the player this phase', ...)
test('Dodge negates only the first hit of a multi', ...)
test('readDefense +1 once per round for telegraphed hits; none for hidden intents; Vanguard block +1 more', ...)
test('passive evasion negates on rng < evasion, no Momentum', ...)
test('Fleeting Shadow: dodge negation → +1 Momentum and +1 AP next round', ...)
test('round start: DoT, AP refill with Frozen/apDrained/Overclock (min 1), ticks, Broken recovery', ...)
test('debuffs: momentumDrain floors at 0, apDrain lowers next AP, stripDefenseBoost', ...)
test('next wave spawns with intents; win after the last wave', ...)
test('lose when the player dies in the same step the last enemy dies (Magma onDeath)', ...)          // Review Focus 2
test('DoT tick at round start can win the fight', ...)                                                 // Review Focus 2
test('intents aimed at a downed companion hit the player', ...)                                        // Review Focus 3
test('saved: Vanguard redirect of a companion-targeted intent sets companionSaved once', ...)
test('ambushed: enemy phase runs before the first player phase', ...)
test('Solar Radiation −1 Momentum at round end; Vacuum oxygen −1/round and 10% max HP at 0', ...)
test('Emergency Nanites heals once below 20% HP', ...)
test('glitch: excess instability chance → −1 AP, 10 damage; none with glitchImmunity', ...)
test('engine functions never mutate their inputs', ...)         // deep-freeze combat and context
test('state stays JSON-safe', () => { expect(JSON.parse(JSON.stringify(c))).toEqual(c); })
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat/engine_rounds.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `engine.js`** to the rules above.
- [ ] **Step 4: Run it and confirm it passes.**
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(combat): engine round loop`.

### Task 11: Engine, story hooks

**Files:** Modify `systems/combat/engine.js`, `systems/combat/actions.js` (`env:` actions). Create `tests/systems/combat/engine_story.test.js`.

**Interfaces:**
- Consumes: `combat.script` (`beats`, `environment`, `phaseLines`, `offer`, `surrender`), set by `createCombatState` from the encounter definition.
- Produces: `resolveChoice(combat, choiceId, context, rng)`, and `pendingChoice` shapes:
  - `{ kind: 'surrender', enemyUid, options: ['spare','execute','interrogate'] }`
  - `{ kind: 'offer', options: ['accept','decline'], text }`

**Surrender (§8.1):**
- Trigger: after any step, an enemy with `surrender: true`, not yet offered, at HP ≤ 25% of max, sets `pendingChoice`. Once per enemy.
- Outcomes:
  - `spare` → the enemy leaves with `surrendered: true`; it counts as defeated for rewards and kill progress.
  - `execute` → the enemy is defeated.
  - `interrogate` → charisma DC 12. Success = spare plus one extra loot roll from its drops (recorded in `defeated[].bonusDrop`). Failure = the enemy flees: it leaves with no rewards and doesn't count as defeated.
- Flags come from `script.surrender[option]` (`setFlags`, `incFlags`, `reputation`), accumulated into `outcome.flags`. Defaults when the script has none:
  - spare → reputation `{ [faction]: +3 }`
  - execute → `{ [faction]: −3 }` and `incFlags: { executions: 1 }`
  - interrogate → none
- `faction` is the encounter's `faction`; with a null faction there's no reputation write.

**Boss phases:**
- Thresholds and buffs come from `bosses` data `phases` (`threshold`, `attackBuff`, `defenseBuff`, `defenseNerf`), as the old `checkPhaseTransition`.
- On entering a phase: emit `phase`, plus `line` from `script.phaseLines[phaseIndex]` if present. The phase's `hiddenIntent` takes effect.

**Offer:** `script.offer = { atPhase, text, accept: { outcome: 'win', setFlags?, reputation? }, decline: {} }`. Entering `atPhase` sets `pendingChoice` (kind `offer`). `accept` ends the fight with `outcome.type = accept.outcome`; `decline` continues.

**Beats:**
- `script.beats = [{ when: { enemyHpBelow, enemy } | { round } | { enemyDefeated }, line: { speaker, text } }]`. `enemy` and `enemyDefeated` are spawn indexes.
- Each beat fires once when its condition first holds, and emits `line`.

**Environment actions:**
- `script.environment = [{ id, label, ap, roll?: { attribute, dc }, effect: { damageAll?, damage?, stunAll?, applyStatusAll? } }]`
- Offered as `env:<id>` while unused. Costs AP. The roll uses the Task 9 formula; a failure spends the AP with no effect. Each action works once per fight.

- [ ] **Step 1: Write the failing tests**

```js
test('surrender pauses at ≤25% HP once per enemy; actions throw until resolved', ...)    // Review Focus 4
test('spare: surrendered counts as defeated; default rep +3', ...)
test('execute: default rep −3 and executions +1; script overrides defaults', ...)
test('interrogate: success adds bonusDrop; failure flees without rewards', ...)
test('boss phase applies data buffs, emits phase + scripted line, hides intents when hiddenIntent', ...)
test('offer: accept ends the fight with the scripted outcome; decline continues', ...)
test('beats fire once', ...)
test('env action: AP spent, roll vs DC, effect once, unavailable after use', ...)
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat/engine_story.test.js`.
- [ ] **Step 3: Implement the hooks.**
- [ ] **Step 4: Run it and confirm it passes.**
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(combat): surrender, boss phases, offers, beats, environment actions`.

### Task 12: Balance harness

**Files:** Create `tools/combat-balance-lib.js`, `tools/combat-balance.js` (CLI; prints a table), `tests/tools/combat_balance.test.js`.

**Interfaces:**
- Consumes: the engine API (Task 10), `data/enemies.js`, `data/class-kits.js`.
- Produces: `runBalance({ fights, seed, classes, policies, groups }) -> [{ role, policy, group, winRate, avgRounds }]`.
- The lib must not use `import.meta`, so babel-jest can load it.

**Setup:**
- **Policies:**
  - `attackBlock`: Attack, Block, Attack.
  - `specialFirst`: the most expensive affordable special, otherwise Attack.
  - `reader`: Block or Dodge when an incoming telegraphed hit is ≥ 20% of current HP (Dodge against a single heavy, Block against a multi), otherwise special or Attack.
- **Groups:** Xenobot ×3; Void Corsair Reaver ×2 + Corsair Medic; Ashen Hulk.
- **Characters:** level 3, no skills, starting gear, Vance at level 1.

- [ ] **Step 1: Write a failing smoke test:** `runBalance({ fights: 5, seed: 1, … })` returns one row per role × policy × group, each with `winRate` in [0,1] and `avgRounds > 0`.
- [ ] **Step 2: Run it and confirm it fails.** Run `node node_modules/jest/bin/jest.js tests/tools/combat_balance.test.js`.
- [ ] **Step 3: Implement the lib and the CLI.**
- [ ] **Step 4: Run the test (PASS), then run the CLI.** Run `node tools/combat-balance.js --fights 200 --seed 7` and paste the table into the checkpoint report. Healthy: `reader` beats `attackBlock` by at least 15 points of win rate for every class, and average rounds fall in 3–5. If not, tune numbers in Tasks 4–8 data and re-run. Report the final table either way.
- [ ] **Step 5: Checkpoint.** Full suite green, plus the table. Suggested message: `chore(tools): seeded combat balance harness`.

---

## Phase B: Controller, data, screen (not wired yet)

### Task 13: Encounter data: random groups, derelict, ambushes

**Files:** Create `data/encounters.js`, `tests/data/encounters.test.js` (`@jest-environment node`).

**Interfaces:**
- Produces:
  - `export const ENCOUNTERS = { [id]: EncounterDef }` (shape in Task 9)
  - `export const RANDOM_GROUPS = { [locationId]: [{ id, enemies: string[], faction, weight }] }`
- **Location keys:** every id in `data/locations.js` (`terra_prime, xylo_delta, nebula_outpost, norkon_outpost, inferno_ix, crio_prime, galactic_nexus`) plus `'derelict'`.
- **Groups:**
  - Each location gets 2–4 groups built from the enemies whose old `locations` include it, plus the support enemies where they fit.
  - **Void Corsair Reaver groups at `nebula_outpost` and `norkon_outpost`**, with `faction: 'corsairs'`. This fixes the Reaver bounties (spec §11).
  - `galactic_nexus` has no enemies today; it gets one corsairs group and one syndicate group *(plan call)*.
- **Written entries:**
  - `derelict_void_sentinel`: `enemies: ['Void Sentinel Alpha']`, no `onLose` (the derelict uses `failRun`).
  - `ambush_corsairs`: `['Void Corsair Reaver','Corsair Gunner']`, faction corsairs.
  - `ambush_federation`: `['Federation Patrol Cruiser']`, faction federation.
  - `ambush_bounty_hunter`: `['Void Corsair Bounty Hunter']`, faction corsairs.

- [ ] **Step 1: Write the failing test:**
  - every location key has at least one group;
  - every enemy name exists in `enemies` or `bosses`;
  - group sizes are 1–3;
  - `faction` is in `[null,'federation','corsairs','syndicate']`;
  - Reavers appear at nebula_outpost and norkon_outpost;
  - every `ENCOUNTERS` entry has exactly one of `enemies`/`waves`, with known names.
- [ ] **Step 2: Run it and confirm it fails.** Run `node node_modules/jest/bin/jest.js tests/data/encounters.test.js`.
- [ ] **Step 3: Write the data.**
- [ ] **Step 4: Run it and confirm it passes.**
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(data): random groups, derelict boss and ambush encounters`.

### Task 14: Combat controller and combat log text

**Files:** Create `systems/combat-controller.js`, `systems/combat-log.js`, `tests/systems/combat-controller.test.js`, `tests/systems/combat-log.test.js`. Modify `systems/quests.js`: export `applyReputation(reputation)`, extracted from the inline `choice.reputation` write in `evaluateChoice`, with unchanged behaviour.

**Interfaces:**
- Consumes: the engine API, `situation.js`, `ENCOUNTERS`, `RANDOM_GROUPS`.
- Produces (`combat-controller.js`):
  - `initCombatController(deps)`
  - `startEncounter(id, { questId = null } = {})`: throws for an unknown id, or when `state.combat` is active (Review Focus 5).
  - `startRandomEncounter()`, `startDerelictFight({ boss = false })`, `startAmbush(factionId)`
  - `performAction(action)`, `setTarget(uid)`, `endTurn()`, `chooseOption(choiceId)`
  - `resumeFromSave()`, `buildContext() -> Context`
- Produces (`combat-log.js`): `formatEvent(event, combat) -> string | null`, one formatter per event type in Shared shapes. An unknown type throws.
- **deps** (injected; tests mock them all):

  ```js
  { state, data: { enemies, bosses, items, locations }, encounters: { ENCOUNTERS, RANDOM_GROUPS },
    ui: { addLog, showScreen, updateUI, setScene, showDialog, showDialogue, showDialogueRoll, showVictoryMessage, renderCombat },
    equipment: { getEffectiveStats }, skills: { hasSkill, getPassiveBonus, hasSpecialization },
    cybernetics: { getActiveSynergies, getSystemInstability, getModStatsBonus },
    companions: { getActiveCompanion, addTrust, getCompanionAbilityValue, resetCompanionTalkFlags },
    character: { gainXp, getEffectiveAttribute },
    quests: { checkQuestProgress, resolveEncounterStep, applyQuestFlagWrites, applyReputation, triggerChoiceStepIfActive },
    achievements: { checkAchievement }, ship: { getMedbayHealAmount, getScannerLevel }, derelict: { failRun },
    settings: { getDifficulty }, rng: Math.random }
  ```
  `getScannerLevel` is a new one-line export in `systems/ship.js`: the Scanner Array module level that `getScannerBonus` already reads. `getEffectiveAttribute` is currently exported from `quests.js`; pass that function as is.

**`buildContext` mapping (§6.7):**
- **Player stats:**
  - attack and defense are computed exactly as the old `playerAttack`/`enemyTurn` compute them (`getEffectiveStats` plus `getPassiveBonus('attack')`), minus stance, which now lives in the engine.
  - `critChance` = (Rogue 0.25, else 0.15) + `getPassiveBonus('critChance')`; `critMultiplierBonus` = 0.5 with `targeting_matrix`.
  - `evasion` = `getPassiveBonus('dodgeChance')` + 0.05 with `synaptic_accelerator` + `getModStatsBonus('dodgeChance')`, capped at 0.35 *(cap is a plan call)*.
  - `damageReduction` = 0.10 with `subdermal_plating`.
  - `damageType` = `weaponDamageType(items, equipment.weapon)`.
- **Passives:**
  - `maxMomentumBonus` and `startMomentum` = 1 with `sci_energymatrix`.
  - `energySiphon` = `getPassiveBonus('energySiphon') > 0`.
  - `fleetingShadow` = `hasSkill('rogue_fleeting_shadow')`.
  - `overcharge` from the head + torso synergy.
  - The other passives map 1:1 from `getPassiveBonus`.
- **inventory:** counts of `state.inventory` items whose `effect` is `heal` or `damage`.

**Starting a fight:**
- Resolve the definition, `createCombat`, `state.combat = combat`, `combat.log = []`, `state.gameState = 'combat'`, `showScreen('combat')`.
- `setScene`: the boss if present (kind `boss`, id = boss `id`), else the first enemy (kind `enemy`, id = name).
- `resetCompanionTalkFlags()`. Show `intro` via `showDialogue` (same call shape `quests.js` uses) before the first render.
- After every engine call: append formatted lines to `combat.log` and `addLog`; remove used items from `state.inventory`; write `combat.oxygen` back to `state.derelict.oxygen`; show `roll` events via `showDialogueRoll`; `renderCombat`.

**Outcome:**
- **Win:**
  - For each `defeated` entry: XP `rewardXp`; credits `floor(rewardXp × (0.8 + rng() × 0.4))` (×3 boss); loot = a random drop, through `rollRarity(loot, isBoss ? 0.15 : 0)`, plus `bonusDrop`; equipment drop chance 20% (boss 50%) through `rollRarity` (0.05 / 0.25); `checkQuestProgress('kill', name, 1)`.
  - Once per win: `healOnKill`; energy restored to max (unchanged behaviour, since scanning still spends energy); `stats.enemiesDefeated += defeated.length`; `stats.bossesDefeated += bosses`; `checkAchievement('combat')`; the Void Sentinel blueprint override and `derelict.bossDefeated`.
  - Write `onWin` flags and reputation, and the outcome's `flags`.
  - Medbay heal. Then `gameState` `'derelict'` or `'exploring'`. **No automatic next exploration.**
  - Inside the derelict, loot goes to `state.derelict.currentLoot`.
- **Companion:** `companionDowned` → `addTrust(id, -5)`; `companionSaved` → `addTrust(id, 2)` and a "saved" log line from `combat-log.js`. Task 18 swaps in the companion's own callouts.
- **Lose:**
  - Inside the derelict → `failRun()`.
  - Else, with `onLose`: show its text via `showDialogue`; write its flags and reputation; HP = `floor(maxHp × 0.5)`; credits unchanged. Result `'lose'`.
  - Else, the setback: HP = `floor(maxHp × 0.5)`; credits −`floor(credits × 0.1)`; log it. Result `'setback'`.
  - Then back to exploring.
- After any end: `state.combat = null`. If the fight was started with a `questId`, call `quests.resolveEncounterStep(questId, result)` with `result` = `'win'`, `'lose'` or `'setback'`. Task 16 decides what each result means for the quest.

**Derelict fights** are not avoidable. `startDerelictFight()` picks a weighted `RANDOM_GROUPS.derelict` group with no situation card; `startDerelictFight({ boss: true })` starts `derelict_void_sentinel`.

**Random encounter:**
- Pick a weighted group from `RANDOM_GROUPS[state.currentLocation]`; a location missing from the table throws.
- Show `showDialog(title, html, options)`, listing the enemies and the options from `getSituationOptions`.
  - `avoided` → `gainXp(avoidXp)`, deduct the cost, log it.
  - `fight` → `startEncounter`, using a synthetic definition from the group (`{ title, enemies, faction }`).
  - `ambushed` → the same with `ambushed: true`.

- [ ] **Step 1: Write the failing tests** (jsdom; deps mocked; seeded rng)

```js
test('startEncounter throws for an unknown id', ...)
test('startEncounter while a fight is active throws and leaves state.combat unchanged', ...)          // Review Focus 5
test('win: XP, credits, loot and kill progress per defeated (incl. surrendered); stats; achievement; energy restored; exploring; no simulateExploration', ...)
test('win with questId → resolveEncounterStep(questId, "win"); onWin flags written', ...)
test('lose with onLose: dialogue text, flags, HP 50%, credits unchanged, resolveEncounterStep(questId, "lose")', ...)
test('lose without onLose: HP 50%, −10% credits, resolveEncounterStep(questId, "setback")', ...)
test('derelict: group fights skip the situation card; loot to currentLoot; loss → failRun; Void Sentinel → blueprint + bossDefeated; oxygen written back', ...)
test('companion downed −5 trust; saved +2 trust once', ...)
test('random: options shown; avoided → 50% XP and cost; failed roll → ambushed start', ...)
test('items used in a fight are removed from state.inventory', ...)
test('buildContext maps §6.7 passives', ...)     // energymatrix → maxMomentumBonus 1 + startMomentum 1; plating → 0.10; synaptic → +0.05
// combat-log.test.js
test('every event type formats to text; unknown type throws', ...)
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat-controller.test.js tests/systems/combat-log.test.js`.
- [ ] **Step 3: Implement both modules and the two small exports** (`applyReputation`, `getScannerLevel`).
- [ ] **Step 4: Run them and confirm they pass.**
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(combat): controller applies outcomes to the game`.

### Task 15: Combat screen

**Files:** Create `systems/ui/combat-ui.js`, `tests/systems/combat-ui.test.js`. Modify `style.css` (a `.tc-*` block with `--tc-*` custom properties) and `data/theme.js`, adding keys: `combatRound`, `combatMomentum`, `combatEndTurn`, `combatOrder`, `combatEngage`, `combatNotYet`, `combatFight`, `combatSneak`, `combatTalk`, `combatPay`, `combatWaveThrough`, `combatHiddenIntent` (`'???'`).

**Interfaces:**
- Consumes: `getAvailableActions`, `visibleIntent`, `companionOrderOptions`.
- Produces:
  - `initCombatUI({ root, getStatusIcon, tToken, onAction, onTarget, onEndTurn, onChoice })`
  - `renderCombat(combat, context)`
- The module stays presentational: it makes no rule decisions beyond reading `enabled` and `reason`.

**Layout (§9.1):**
- Round header.
- An enemy card per living enemy: name, HP bar and numbers, BRK bar, status icons, visible intent label. The card is clickable to set the target; the target card gets `.tc-target`.
- Companion card: HP and intent; `.tc-downed` when downed.
- Player panel: HP, AP pips (`●`/`○`), Momentum pips (`◆`/`◇`), stance.
- Action bar from `getAvailableActions`. Disabled buttons carry `title = reason`. Items open an inline list; Order opens the companion abilities.
- An End Turn button, enabled whenever `phase === 'player'` and there's no `pendingChoice`.
- A choice panel for `pendingChoice`; while it's open, every action is disabled.
- The last 8 lines of `combat.log`.
- The environment banner when `context.environment` is set.

- [ ] **Step 1: Write the failing tests** (jsdom fixture root)

```js
test('renders one card per living enemy with HP, BRK and intent text; ??? for hidden', ...)
test('clicking an enemy card calls onTarget(uid); target card has .tc-target', ...)
test('disabled actions carry the reason as title', ...)
test('End Turn is enabled with leftover AP and with no affordable action', ...)             // Review Focus 4
test('pendingChoice shows the choice panel and disables every action', ...)                  // Review Focus 4
test('Momentum and AP pips match state', ...)
test('companion card shows intent and downed state', ...)
test('log shows the last 8 lines', ...)
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/combat-ui.test.js`.
- [ ] **Step 3: Implement it.** Build DOM with `document.createElement` and `textContent` (story text is data; no `innerHTML` with data).
- [ ] **Step 4: Run it and confirm it passes.**
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `feat(ui): tactical combat screen`.

### Task 16: Quest engine support for encounters

**Files:** Modify `systems/quests.js`. Create `tests/systems/quests_encounters.test.js`.

**Interfaces:**
- Consumes: `deps.combat.startEncounter(id, { questId })` (Task 14).
- Produces:
  - Step type `encounter`: `{ type: 'encounter', encounter: '<id>', rewards?, dialog? }`.
  - Choice-step field `encounterBefore: '<id>'`: the fight runs before the step's choice dialog. Done-state is kept in `activeQuest.encounterDone`, reset whenever `currentStep` changes.
  - Choice field `triggerCombat: { encounter: '<id>' }`. The legacy `{ enemyName, boss }` keeps working until Task 17 removes it.
  - `offerEncounter(questId)`, `getPendingEncounter(locationId) -> { questId } | null`, `resolveEncounterStep(questId, 'win' | 'lose' | 'setback')`.

**Rules:**
- `triggerChoiceStepIfActive` treats an `encounter` step, or a choice step with an undone `encounterBefore`, by calling `offerEncounter`. The existing `atNpc` gate for the special branching quests applies unchanged.
- `offerEncounter` uses `showDialog`, with title = the encounter's `title`, text = its `briefing`, and two choices:
  - `tToken('combatEngage')` → `deps.combat.startEncounter(id, { questId })`
  - `tToken('combatNotYet')` → log "the fight waits; explore to engage"
- `getPendingEncounter(locationId)`: the first active quest whose current step is an encounter (or has an undone `encounterBefore`), that is not one of the special branching quests (those are offered at their NPC), and whose `requiredPlanet` is absent or equals `locationId`.
- `resolveEncounterStep(questId, result)`. The controller calls it after every fight it started with a `questId`:
  - The current step is an `encounter` step for this fight:
    - `'win'` → `completeStep(questId)`: rewards, then advance.
    - `'lose'` → advance to the next step without step rewards, then `advanceToVisibleStep` and `triggerChoiceStepIfActive`.
    - `'setback'` → nothing; the step stays so the player can retry.
  - The current step has `encounterBefore` for this fight:
    - `'win'` or `'lose'` → set `encounterDone = true`, then `triggerChoiceStepIfActive(questId)` so the choice dialog shows.
    - `'setback'` → nothing.
  - Neither, which means the fight came from a choice's `triggerCombat` and the quest has already advanced → `triggerChoiceStepIfActive(questId)`.
- `evaluateChoice` with `triggerCombat.encounter`:
  - Applies the choice's consequences and advances, as today.
  - Then calls `deps.combat.startEncounter(id, { questId })`.
  - **Does not** call `triggerChoiceStepIfActive` for the new step; `resolveEncounterStep` does that after the fight.
- `checkQuestProgress` ignores `encounter` steps, the same way it ignores `choice`.
- *Plan call:* `onLose.questStep` (spec §7) is not implemented. Every main-story loss advances past the fight, and no shipped encounter needs a jump. Add it when a branch needs one.

- [ ] **Step 1: Write the failing tests** (fixture quests; mocked deps)

```js
test('an encounter step offers Engage / Not yet; Engage starts the encounter with questId', ...)
test('special branching quests offer encounters only at the NPC', ...)
test('getPendingEncounter respects requiredPlanet and skips branching quests', ...)
test('win completes the step with rewards; lose advances without rewards; setback leaves the step', ...)
test('encounterBefore: fight first, then the choice dialog; setback leaves it undone; encounterDone resets on step change', ...)
test('triggerCombat.encounter: consequences applied, encounter started, next step offered only after resolveEncounterStep', ...)
test('kill progress does not advance encounter steps', ...)
test('legacy triggerCombat.enemyName still works', ...)
```

- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/quests_encounters.test.js`.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run it, then the full suite.** `branching_quests` and `wiring` must stay green.
- [ ] **Step 5: Checkpoint.** Suggested message: `feat(quests): encounter steps, encounterBefore, triggerCombat.encounter`.

---

## Phase C: The switch

### Task 17: Cut over to the new engine

**Files:**
- Modify: `game.js`, `index.html`, `systems/events.js`, `systems/derelict.js`, `systems/locations.js`, `systems/inventory.js`, `systems/saveload.js`, `systems/equipment.js`, `systems/exploration.js`, `systems/quests.js`, `data/quests.js`, `data/encounters.js`.
- Modify tests: `tests/systems/wiring.test.js`, `tests/systems/saveload.test.js`, `tests/systems/branching_quests.test.js`, `tests/systems/derelict.test.js`, `tests/systems/inventory.test.js`, `tests/systems/exploration.test.js`, `tests/data/quest_combat_targets.test.js`.

**Interfaces:**
- Consumes: Tasks 14–16.
- Produces: the game runs only on the new engine. `systems/combat.js` remains on disk, imported only by its own old tests.

**Changes:**
- **`game.js`:**
  - Wire `initCombatController` and `initCombatUI` (root `#combatRoot`).
  - Pass `combat: { startEncounter }` to quests; `{ startRandomEncounter }` to events; `{ startDerelictFight }` to derelict; `{ startAmbush }` to locations; `{ resumeFromSave }` to saveload; `quests: { getPendingEncounter, offerEncounter }` to exploration.
  - Remove the old `initCombat` calls and imports, and the `window.playerAttack`/`playerBlock`/… and combat-item globals.
- **`index.html`:**
  - Replace the inner markup of `#combatScreen` with `<div id="combatRoot" class="tc-root"></div>`.
  - Remove `#combatItemModal`.
- **`events.js`:**
  - The combat band shrinks from `[0.40, 0.65)` to `[0.40, 0.50)`, and loot widens to `[0.50, 0.80)`. Update the comments and the scanner reroll band to match.
  - `handleEvent` COMBAT → `startRandomEncounter()`. The scan ambush → `startRandomEncounter()`.
- **`derelict.js`:** `triggerCombat` → `startDerelictFight()`; `triggerBossCombat` → `startDerelictFight({ boss: true })`. Wrap the location swap in `try/finally` (spec §11).
- **`locations.js`:** `triggerTravelAmbush` keeps `completeTravel`, then calls `deps.combat.startAmbush(factionId)`. Remove the inline templates and the dynamic imports.
- **`inventory.js`:** remove `openCombatItemMenu`, `closeCombatItemMenu` and `useCombatItem`, and their tests. Items are engine actions now.
- **`saveload.js`:**
  - Save `combat: state.combat` instead of `enemy`/`playerStatusEffects`/`enemyStatusEffects`.
  - Load: `saveData.combat` → restore it and call `resumeFromSave()`.
  - `gameState === 'combat'` without `combat` (an old save) → `'exploring'`, plus the log line "Your saved fight could not be restored; you are back on patrol." (Review Focus 1).
  - New game and restart set `state.combat = null`.
- **`equipment.js`:** `getEffectiveStats` stops applying stance modifiers; the engine owns them.
- **`exploration.js`:** in `simulateExploration`, before the random event, `getPendingEncounter(state.currentLocation)` → `offerEncounter(questId)`, then return.
- **`quests.js`:** remove the legacy `triggerCombat.enemyName` / `encounterBoss` path. An unknown shape throws.
- **Data:**
  - Convert the 16 `triggerCombat` sites to `{ encounter }`: `story_act1*` → `act1_security_breach`; `story_act2_fed*` → `act2_fed_hangar_ambush`; `story_act2_cor*` → `act2_cor_security_overload`; `story_act2_syn*` → `act2_syn_radiation_purge`.
  - Add those four to `ENCOUNTERS` in minimal form (`title`, `enemies` matching today's single enemy, plus one group-mate). Task 18 writes them out.

- [ ] **Step 1: Update the tests first.** `wiring.test.js` gains (and loses its old-engine assertions):

```js
test('a quest triggerCombat starts the written encounter', ...)       // state.combat.encounterId === 'act1_security_breach'
test('derelict boss room starts derelict_void_sentinel', ...)          // state.combat.enemies[0].name === 'Void Sentinel Alpha'
test('a COMBAT explore event shows the situation card; Fight starts a group fight', ...)
test('travel ambush starts ambush_corsairs', ...)
test('save mid-fight, load → same round, same intents', ...)            // Review Focus 1
test('old save with enemy and gameState combat → exploring, fight dropped', ...)   // Review Focus 1
test('a pending encounter step is offered on explore at the right planet', ...)
```
  `quest_combat_targets.test.js`: every `triggerCombat.encounter` exists in `ENCOUNTERS`, and no `enemyName` remains. Remove the old-engine cases from `branching_quests`, `derelict` and `inventory` tests, and point them at the new calls.
- [ ] **Step 2: Run them and confirm they fail.** Run `node node_modules/jest/bin/jest.js tests/systems/wiring.test.js tests/systems/saveload.test.js tests/data/quest_combat_targets.test.js`.
- [ ] **Step 3: Make the changes listed above.**
- [ ] **Step 4: Run the full suite.** Expected: all green, including the old `combat*.test.js` files, which still test `combat.js` in isolation.
- [ ] **Step 5: Manual smoke test.** Run `npm start`, open `http://localhost:8080` in the built-in browser and create a Warrior. Then check:
  - explore until a situation card appears; Fight; finish a fight;
  - take one Act I scripted fight;
  - save mid-fight, reload and load.

  Report what was seen.
- [ ] **Step 6: Checkpoint.** Suggested message: `feat(combat): switch the game to the tactical engine`.

---

## Phase D: Story content and retirement

### Task 18: Story encounters and quest conversion

**Files:** Modify `data/encounters.js`, `data/quests.js`, `data/companions.js` (`callouts`). Create `tests/data/story_encounters.test.js`.

**Interfaces:**
- Consumes: the encounter definition shape (Task 9); the quest fields (Task 16).
- Produces: the content below. Dialogue is drafted in the voice of `docs/lore.md`, and every drafted text field gets a `// DRAFT` comment for the owner to edit.

**Scripted fights (from Task 17's minimal entries; written out here):**
- `act1_security_breach`, `act2_fed_hangar_ambush`, `act2_cor_security_overload`, `act2_syn_radiation_purge`.
- Each gets: 2–3 enemies, `intro`, at least 1 beat, 1 environment action, `surrender` lines where the foes are human, `onWin` flags, and `onLose { text, setFlags }`.

**Kill steps → `encounter` steps.** Each step is converted in place (same index); rewards are kept.

| Quest step | Encounter id: group |
|---|---|
| `quest_001` (add `steps: [{ type:'encounter', encounter:'q001_landing_zone' }]`) | Xenobot ×3 |
| `quest_003` (same pattern) | `q003_plasmavore_nest`: waves [Plasmavore ×3], [Plasmavore ×2] |
| `story_01` / `_scientist` step 0 | `story01_patrol`: Xenobot |
| `story_01_warrior` step 0 | `story01_patrol_warrior`: Xenobot ×2 |
| `story_01_rogue` step 0 | `story01_patrol_rogue`: Void Corsair Reaver *(fixes the Rogue blocker)* |
| `quest_branch_01` / `_scientist` step 0 | `branch01_sweep`: Xenobot ×2 |
| `quest_branch_01_warrior` step 0 | `branch01_sweep_warrior`: waves [Xenobot ×2], [Xenobot ×2] |
| `quest_branch_01_rogue` step 0 | `branch01_sweep_rogue`: Reaver ×2 |
| `story_act1` / `_scientist` step 0 | `act1_perimeter`: Xenobot ×3 |
| `story_act1_warrior` step 0 | `act1_perimeter_warrior`: waves [Xenobot ×3] ×2 |
| `story_act1_rogue` step 0 | `act1_perimeter_rogue`: Reaver ×3 |
| `story_act2_fed` / `_rogue` step 0 | `act2_fed_raiders`: Reaver ×3 |
| `story_act2_fed_warrior` step 0 | `act2_fed_raiders_warrior`: waves [Reaver ×3] ×2 |
| `story_act2_fed_scientist` step 0 | `act2_fed_raiders_scientist`: Xenobot ×3 |

**Finales (`encounterBefore` on the step shown):**

| Quest (and class copies) | Step | Encounter: group |
|---|---|---|
| `story_act2_fed*` | 4 ("Patrol Successful") | `act2_fed_finale`: Overlord Xylar + 2 Xenobot adds |
| `story_act2_cor*` | 4 | `act2_cor_finale`: The Great Sandworm |
| `story_act2_syn*` | 4 | `act2_syn_finale`: written group of 3 (builder's pick from Norkon enemies and support units) |
| `story_act3*` | 0 ("The Peace Summit") | `act3_summit_guardian`: Void Stalker Alpha + 1 Void Stalker; `phaseLines` for its Cloaked phase |

- Every boss encounter has `phaseLines` and `onLose`. Xylar also gets an `offer` *(plan call: one boss deal, as an example of the mechanic)*.
- `data/companions.js` gets `callouts: { saved, heavy, support, downed }`: one drafted line each per companion.
- **Controller change** (`systems/combat-controller.js`, with tests in `combat-controller.test.js`): log the active companion's callouts. `saved` and `downed` replace the generic lines. `heavy` and `support` are logged the first time per fight an enemy shows an intent of that kind.

- [ ] **Step 1: Write the failing data test:**
  - every quest `encounter`, `encounterBefore` and `triggerCombat.encounter` resolves in `ENCOUNTERS`;
  - no main-story step of `type: 'kill'` remains;
  - every encounter referenced by an `isMainStory` quest has `onLose.text`;
  - group sizes ≤ 3 per wave;
  - `quest_001`/`quest_003` have one encounter step each;
  - every companion has the four callouts;
  - `story_01_rogue`'s encounter contains a Reaver.
- [ ] **Step 2: Run it and confirm it fails.** Run `node node_modules/jest/bin/jest.js tests/data/story_encounters.test.js`.
- [ ] **Step 3: Write the content and the conversions.**
- [ ] **Step 4: Run the full suite.** `class_quests_turnin`, `branching_quests` and `quests` tests that assumed kill steps are updated to the encounter flow; their intent (the turn-in works, the branches route) stays the same.
- [ ] **Step 5: Manual playthrough.** As a Rogue: `story_01` through the Act I perimeter fight, including one deliberate loss, to see the loss text and flag. Report what was seen.
- [ ] **Step 6: Checkpoint.** Suggested message: `feat(story): written encounters for the main story, boss finales`.

### Task 19: Story XP pacing report

**Files:** Create `tools/story-xp-lib.js`, `tools/story-xp.js`, `tests/tools/story_xp.test.js`.

**Interfaces:**
- Consumes: `data/quests.js`, `data/encounters.js`, `systems/combat/encounter.js` (`rewardXp` at the expected level).
- Produces: `storyXp(role) -> [{ act, xpGuaranteed, levelReached }]`. Guaranteed XP sums quest and choice rewards plus written-encounter `rewardXp` along the standard path. Level uses `gainXp`'s rule: `xpToNext = level × 100`.

- [ ] **Step 1: Write the failing test:** one row per act for each role; XP never decreases; level ≥ 1.
- [ ] **Step 2: Run it and confirm it fails.** Run `node node_modules/jest/bin/jest.js tests/tools/story_xp.test.js`.
- [ ] **Step 3: Implement it.** Run `node tools/story-xp.js` and paste the table.
- [ ] **Step 4: Adjust where needed.** If the four class paths end Act II more than one level apart, add `xpBonus` on the lagging class's encounters (the controller adds `xpBonus` to the win XP; add a controller test for it) until they're within one level. Report the final table for the owner to judge the pace.
- [ ] **Step 5: Checkpoint.** Full suite green. Suggested message: `chore(tools): story XP pacing report`.

### Task 20: Retire the old engine

**Files:**
- Delete (**owner OK required**): `systems/combat.js` and the tests that import it. List them at the time with `grep -l "systems/combat.js\|/combat.js'" tests -r`; today these include `combat.test.js`, `combat_bugfixes.test.js`, `combat_scaling.test.js`, `combat_tactical.test.js`, `combat_thematic.test.js`.
- Modify:
  - `data/enemies.js`: remove `specialAttacks`.
  - `game.js`: remove `combatElements` and any leftover imports.
  - `systems/ui.js`: remove `updateCombatLog` if it is unused.
  - `index.html` and `systems/saveload.js`: remove `#defeatScreen` and `restartGame` if they are unused.
  - `systems/skills.js` and `data/companions.js`: update the skill, specialization and companion descriptions to the §6.7 behaviour; drop the companion `cooldown`/`abilityDesc` that described the old button.
  - `data/cybernetics.js` (or wherever implant descriptions live): update the descriptions.
  - `docs/GalacticQuest.md`: rewrite the combat section.
  - `CLAUDE.md`: the single-test example points to an existing test file.

- [ ] **Step 1: Ask the owner.** List the exact files to delete and wait for an explicit yes. If the answer is no, do every step except the deletions, and note it in `task.md`.
- [ ] **Step 2: Write a failing description test** in `tests/data/descriptions.test.js`: Energy Siphon's description mentions Momentum; Emergency Nanites says 40 HP below 20%; `sci_energymatrix` mentions Momentum; no skill or companion description mentions "Energy" as a combat cost.
- [ ] **Step 3: Run it and confirm it fails, then make the edits and deletions.**
- [ ] **Step 4: Run the full suite.** Run `grep -rn "state.enemy\b\|enemyStatusEffects\|combatStance" systems game.js`. Expected: no matches.
- [ ] **Step 5: Checkpoint.** Suggested message: `chore(combat): retire the old engine`.

---

## Self-review notes (for the reviewer)

- **Spec coverage:** §5 → Tasks 1–11, 14, 15. §6.1 → 3. §6.2–6.4 → 5–7. §6.5 → 1–2, 4. §6.5a → 9, 14, 19. §6.6 → 8, 10, 14. §6.7 → 7, 10, 14, 20. §7 → 14, 16. §8.1 → 11, 18. §8.2 → 9, 13, 14, 17. §8.3 → 4. §8.4 → 17, 18. §8.5 → 16, 17. §9 → 17, 20. §10 → every task, plus 12. §11 → 13, 17, 18.
- **Plan calls that deviate from or extend the spec** (flagged for the owner):
  - The companion starts every fight at full HP.
  - `onLose.questStep` is not implemented.
  - Finales use a new `encounterBefore` field, which keeps step indexes unchanged.
  - The talk DC is 12; the evasion cap is 0.35.
  - `galactic_nexus` gets random groups.
  - Xylar has one example `offer`.
  - The ambush scaling moves to the standard formula (the old ambush used 0.15 per level).
