/** @jest-environment node */
import { runStoryBalance, buildStoryContext, STORY_FIGHTS, POLICIES } from '../../tools/story-balance-lib.js';
import { ROLES } from '../../tools/combat-balance-lib.js';
import { CHAIN_IDS } from '../../tools/story-xp-lib.js';
import { quests } from '../../data/quests.js';

const fightById = id => STORY_FIGHTS.find(f => f.id === id);

const encountersIn = quest => quest.steps.flatMap(step => [
    step.encounter, step.encounterBefore, ...(step.choices || []).map(c => c.triggerCombat && c.triggerCombat.encounter)
]).filter(Boolean);

describe('STORY_FIGHTS', () => {
    const played = ROLES.flatMap(role => CHAIN_IDS.flatMap(baseId => {
        const quest = quests[`${baseId}_${role.toLowerCase()}`] || quests[baseId];
        return encountersIn(quest).map(encounter => ({ role, encounter, planet: quest.requiredPlanet }));
    }));

    test.each(ROLES)('covers exactly the fights a %s can meet in the main story', role => {
        const met = played.filter(p => p.role === role).map(p => p.encounter);
        expect(STORY_FIGHTS.map(f => f.encounters[role]).sort()).toEqual([...new Set(met)].sort());
    });

    test('every fight is on the planet its quest requires', () => {
        played.filter(p => p.planet).forEach(({ role, encounter, planet }) => {
            expect(STORY_FIGHTS.find(f => f.encounters[role] === encounter).planet).toBe(planet);
        });
    });
});

describe('buildStoryContext', () => {
    test('a level 4 Warrior on Terra: levels, spent points, skills and gear all count', () => {
        const ctx = buildStoryContext('Warrior', fightById('fed_xylar'));
        // 15 points: 6 attack, 5 defense, 4 health (+5 HP each); 3 level-ups at +5 HP; Heavy Strikes and Toughness +5 each.
        expect(ctx).toMatchObject({ level: 4, hazardLevel: 1, companion: { id: 'vance' }, inventory: { 'Nano Stimpack': 1 } });
        expect(ctx.player).toMatchObject({ maxHp: 155, hp: 155, attack: 12 + 6 + 5 + 7, defense: 8 + 5 + 5 + 6, maxAp: 4, damageType: 'Thermal' });
    });

    test('hazard comes from the planet; Act I has no companion', () => {
        expect(buildStoryContext('Rogue', fightById('syn_raid')).hazardLevel).toBe(3);
        expect(buildStoryContext('Rogue', fightById('mainframe')).companion).toBeNull();
    });

    test('difficulty and companion can be chosen, and unknown ones throw', () => {
        const fight = fightById('fed_xylar');
        expect(buildStoryContext('Rogue', fight, { difficulty: 'HARD' }).difficulty.enemyHpModifier).toBe(1.3);
        expect(buildStoryContext('Rogue', fight, { companion: null }).companion).toBeNull();
        expect(() => buildStoryContext('Rogue', fight, { difficulty: 'BRUTAL' })).toThrow(/difficulty/i);
        expect(() => buildStoryContext('Rogue', fight, { companion: 'bob' })).toThrow(/companion/i);
    });
});

describe('runStoryBalance', () => {
    const small = { fights: 3, seed: 7, fightIds: ['mainframe'] };

    test('returns one row per fight x class x policy, and is deterministic', () => {
        const rows = runStoryBalance(small);
        expect(rows).toHaveLength(ROLES.length * Object.keys(POLICIES).length);
        rows.forEach(r => {
            expect(r.winRate).toBeGreaterThanOrEqual(0);
            expect(r.winRate).toBeLessThanOrEqual(1);
            expect(r.healthKept).toBeLessThanOrEqual(1);
            expect(r.avgRounds).toBeGreaterThan(0);
        });
        expect(runStoryBalance(small)).toEqual(rows);
    });

    test('throws on an unknown fight', () => {
        expect(() => runStoryBalance({ ...small, fightIds: ['nope'] })).toThrow(/fight/i);
    });
});

// The point of the leaders (implementation plan, 2026-12-23): defending wins, and attacking every turn costs health.
describe('the Act I and II story fights on Normal', () => {
    // Most health attack-only may keep, averaged over the classes. A loss counts as 0.
    const MOST_HEALTH_KEPT = {
        mainframe: 0.8, fed_raiders: 0.75, fed_hangar: 0.75, fed_xylar: 0.78,
        cor_vault: 0.75, cor_sandworm: 0.7, syn_purge: 0.65, syn_raid: 0.78
    };
    const rows = runStoryBalance({ fights: 40, seed: 7, fightIds: Object.keys(MOST_HEALTH_KEPT) });
    const pick = (fight, policy) => rows.filter(r => r.fight === fight && r.policy === policy);

    test.each(Object.keys(MOST_HEALTH_KEPT))('%s: careful play wins at least 95% for every class', fight => {
        pick(fight, 'careful').forEach(r => expect({ role: r.role, fair: r.winRate >= 0.95 }).toEqual({ role: r.role, fair: true }));
    });

    test.each(Object.entries(MOST_HEALTH_KEPT))('%s: attack-only keeps at most %d of its health', (fight, limit) => {
        const kept = pick(fight, 'attackOnly').map(r => r.healthKept);
        expect(kept.reduce((sum, k) => sum + k, 0) / kept.length).toBeLessThanOrEqual(limit);
    });
});
