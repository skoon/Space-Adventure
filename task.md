# Harder Act I and II story fights: checklist

Plan: [implementation_plan.md](implementation_plan.md), approved 2026-12-23.

- [x] 1. Leader rule (`systems/combat/encounter.js`, `engine.js`)
- [x] 2. Charged attacks for Xenobot and Reaver (`data/enemies.js`)
- [x] 3. Story fight balance tool (`tools/story-balance*.js`)
- [x] 4. Fight settings (`data/encounters.js`, quest XP)
- [x] 5. Leader tag on the enemy card
- [x] 6. Full suite, browser check, balance rerun, docs

## Results

- Full suite: 77 suites, 1427 tests, all passing.
- Balance on Normal matches the plan. To rerun: `node tools/story-balance.js` (add `--difficulty HARD` or `--companion none`).
- Longer than the 10-round design cap: the Scientist's Smuggler Patrol (about 13 rounds) and Radiation Purge (about 15). Shorter patrol settings also made it easier, so the approved numbers stay.
- Hard, careful play: Radiation Purge 41% and Hangar 53% for the Scientist, Hangar 78% for the Rogue.
