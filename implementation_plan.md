# Harder Act I and II story fights

**Status:** approved and done, 2026-12-23. Not committed.

**Goal:** make the Act I and II story fights cost something, so that blocking, dodging and choosing targets pay off, without making them unfair to a careful player.

## Why they are easy today

1. **Enemy hits barely hurt.** Damage is enemy attack minus your defense, with a 15% minimum. Enemies in a group also have their attack cut (×0.70 for three). A level 3 Warrior has 16 defense against raiders with 14 attack, so each hit does about 2 damage.
2. **There is nothing to react to.** Xenobots and Reavers appear in most of these fights, and neither has a charged attack. No warned big hit means no reason to block or dodge.
3. **Group fights reward only speed.** Killing enemies quickly is the best defense, so raising all their numbers costs you health but never makes defending the better choice.

The Act III summit already works because one strong enemy leads weaker ones. This plan gives the earlier fights the same shape.

## Approaches tested

| Approach | Result |
|---|---|
| Raise all enemy damage | Rejected. Settings that wake up the Sandworm make the Syndicate purge unwinnable for the Scientist. It also changes every random fight. |
| Raise the minimum damage per hit | Rejected. Costs a little health everywhere and changes no outcomes. |
| Make whole groups tougher | Rejected. Longer fights, still won by attacking. |
| **One strong leader per fight, plus charged attacks for Xenobots and Reavers** | **Recommended.** Set per fight, and the only one where careful play pulled ahead. |

## The design

- **Leader:** a story fight can name one enemy as its leader, with its own health and attack multipliers. The others drop to 0.6 strength, the rule boss fights already use.
- **New charged attacks:** Overcharge Beam (Xenobot) and Boarding Rush (Reaver). Both hit for 2.2× after a one-round warning.
- **Leader tag** on the enemy's card, so you can see who matters.
- **Rewards stay the same.** XP and credits are worked out from today's strength, so levelling pace does not move.

### Starting settings

| Fight | Leader | Health | Attack |
|---|---|---|---|
| Mainframe Sweep (Rogue, Scientist) | first enemy | ×2 | ×1.6 |
| Mainframe Sweep (Warrior) | first enemy, wave 2 | ×1.3 | ×1.8 |
| Smuggler Patrol (Rogue, Scientist) | first enemy | ×2.6 | ×1.6 |
| Smuggler Patrol (Warrior), now 2+2 Reavers instead of 3+3 | first enemy, wave 2 | ×2 | ×2 |
| Ambush in the Hangar | first Reaver | ×2.6 | ×1.8 |
| Overlord Xylar | Xylar | ×1 | ×1.8 |
| Security Overload | first Xenobot | ×1.5 | ×1.4 |
| The Great Sandworm | Sandworm | ×1 | ×2.4 |
| Radiation Purge | Magma Elemental | ×1 | ×0.9 |
| Raid on the Singularity Lab | Reaver | ×2.4 | ×1.2 |

The Warrior's Smuggler Patrol loses two Reavers because it would otherwise run about 14 rounds; the combat design caps big fights at 10.

### Expected results

Simulated on Normal with Vance, one healing item, 80 fights per cell for today and 150 for the rest. Each cell is Warrior / Rogue / Scientist.

| Fight | Attack-only today: health left | Attack-only after: health left | Attack-only after: wins | Careful after: wins |
|---|---|---|---|---|
| Mainframe Sweep | 92 / 86 / 95% | 75 / 74 / 67% | 100 / 100 / 100% | 100 / 100 / 100% |
| Smuggler Patrol | 89 / 96 / 95% | 77 / 71 / 54% | 100 / 100 / 98% | 100 / 100 / 100% |
| Hangar | 98 / 96 / 93% | 77 / 69 / 50% | 100 / 100 / 97% | 100 / 100 / 100% |
| Xylar | 90 / 85 / 78% | 71 / 89 / 57% | 100 / 100 / 95% | 100 / 100 / 100% |
| Security Overload | 97 / 97 / 94% | 94 / 90 / 56% | 100 / 100 / 24% | 100 / 100 / 100% |
| Sandworm | 95 / 92 / 91% | 66 / 62 / 47% | 100 / 100 / 100% | 100 / 100 / 100% |
| Radiation Purge | 82 / 66 / 60% | 68 / 54 / 48% | 100 / 100 / 97% | 100 / 100 / 99% |
| Singularity Lab | 98 / 97 / 95% | 81 / 76 / 56% | 100 / 99 / 99% | 100 / 100 / 100% |

Attack-only wins every fight today. "Careful" blocks or dodges big hits, goes for charging or weak enemies first, and heals.

**What this does and does not achieve**
- **Without a companion, careless play starts losing.** Against the Sandworm, attack-only wins 100 / 55 / 9%, and careful play wins 100% for all three classes.
- **With Vance on Normal, a Warrior or Rogue can still win by only attacking.** It costs them more health. In the group fights, careful play leaves them about as healthy as attacking does.
- **Hard is where the Scientist struggles.** Careful play wins 50–64% in the Hangar, Purge and Lab fights, and 78% in Security Overload.
- **Easy stays easy.** Every class wins every fight by only attacking.
- **Gear matters for the Lab raid.** With no gear, careful play wins 99 / 85 / 73%.
- **Losing never blocks the story.** Every one of these fights already continues it with a consequence.

## Steps

Each step starts with a failing test. Nothing is committed; commits are yours.

### 1. Leader rule
- [x] Tests in `tests/systems/combat/encounter.test.js`:
  - The leader gets its own multipliers and skips the group cut; the others are at 0.6.
  - In a boss fight only the boss is multiplied.
  - `rewardXp` for every enemy equals the value without a leader.
  - A leader in wave 2 leaves wave 1 as it is today.
  - A bad wave or enemy number, or a multiplier that is not above 0, throws an error.
  - A fight saved before this change still loads and starts its next wave.
- [x] `systems/combat/encounter.js`: encounters accept `leader: { wave, enemy, hp, attack }` (`wave` and `enemy` default to 0). `buildWave(names, context, rng, firstUid = 1, leader = null)` applies it and marks the enemy `isLeader`. Combat state keeps `leader`.
- [x] `systems/combat/engine.js` line 109: pass the leader when building its wave.

### 2. Charged attacks
- [x] Tests in `tests/data/enemy_moves.test.js`: both moves exist, are `heavy`, multiply by 2.2, charge for 1 round and target the player.
- [x] `data/enemies.js`: add both moves with weight 2. Names marked `// DRAFT` for you to edit.

### 3. Story fight balance tool
- [x] Add `tools/story-balance-lib.js` and `tools/story-balance.js`: play each reachable story fight at its real level, planet hazard and gear, as attack-only and as careful.
- [x] Add `tests/tools/story_balance.test.js` (fixed seeds, a few seconds): careful play wins at least 95% for every class on Normal with Vance, and attack-only ends with less health than the limits set from the table above. It fails at this point, because the fights are still easy.

### 4. Fight settings
- [x] `tests/data/story_encounters.test.js`: every leader points at a real enemy; update the Warrior patrol roster to 2+2.
- [x] `data/encounters.js`: add the settings table. Step 3's test now passes.
- [x] Add the XP lost with the two removed Reavers (about 70) to that quest step's reward, and compare `node tools/story-xp.js` before and after.

### 5. Leader tag
- [x] Test in `tests/systems/combat-ui.test.js`: only the leader's card shows the tag.
- [x] `systems/ui/combat-ui.js` (`enemyCard`), a `combatLeader` word in `data/theme.js`, and a small style next to the existing combat styles.

### 6. Check
- [x] Full test suite.
- [x] In the browser, on a phone-size and a desktop screen: play one group fight and one boss fight, including a save and reload while the leader is charging.
- [x] Rerun the balance tool on Easy, Normal and Hard, with and without a companion, and report the results against the table.
- [x] Update the combat section of `docs/GalacticQuest.md`.

## Side effects to know about

- **Random fights change slightly.** Xenobots and Reavers also appear there, so they will use the new charged attacks. Their health and normal damage stay the same. I recommend this, since those fights have the same "nothing to react to" problem.
- **The simulator is a stand-in for a player.** It shows direction well, but your own playtest should decide the final numbers. They all sit in one data file.

## Not included

- The first scout fight, which stays gentle as the introduction, and the Act III summit.
- The Perimeter and Security Breach fights: they belong to a quest (`story_act1`) that currently cannot be started.
- The two bugs in the backlog.
