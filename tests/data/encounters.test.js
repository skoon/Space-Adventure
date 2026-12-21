/** @jest-environment node */
import { ENCOUNTERS, RANDOM_GROUPS } from '../../data/encounters.js';
import { enemies, bosses } from '../../data/enemies.js';
import { locations } from '../../data/locations.js';

const KNOWN_NAMES = new Set([...enemies, ...bosses].map(e => e.name));
const FACTIONS = [null, 'federation', 'corsairs', 'syndicate'];
const LOCATION_KEYS = [...Object.keys(locations), 'derelict'];

const allGroups = Object.entries(RANDOM_GROUPS).flatMap(([loc, groups]) => groups.map(g => ({ loc, ...g })));

describe('RANDOM_GROUPS', () => {
    test('every location (and the derelict) has 2-4 groups, with no stray keys', () => {
        expect(Object.keys(RANDOM_GROUPS).sort()).toEqual([...LOCATION_KEYS].sort());
        LOCATION_KEYS.forEach(loc => {
            expect(RANDOM_GROUPS[loc].length).toBeGreaterThanOrEqual(2);
            expect(RANDOM_GROUPS[loc].length).toBeLessThanOrEqual(4);
        });
    });

    test('every enemy name exists in enemies or bosses', () => {
        allGroups.forEach(g => g.enemies.forEach(name => expect(KNOWN_NAMES.has(name)).toBe(true)));
    });

    test('group sizes are 1-3', () => {
        allGroups.forEach(g => {
            expect(g.enemies.length).toBeGreaterThanOrEqual(1);
            expect(g.enemies.length).toBeLessThanOrEqual(3);
        });
    });

    test('factions are valid', () => {
        allGroups.forEach(g => expect(FACTIONS).toContain(g.faction));
    });

    test('weights are positive integers and ids are unique and location-prefixed', () => {
        allGroups.forEach(g => {
            expect(Number.isInteger(g.weight) && g.weight > 0).toBe(true);
            expect(g.id.startsWith(`${g.loc}_`)).toBe(true);
        });
        const ids = allGroups.map(g => g.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    test('Reavers appear at nebula_outpost and norkon_outpost as corsairs', () => {
        ['nebula_outpost', 'norkon_outpost'].forEach(loc => {
            const reaver = RANDOM_GROUPS[loc].filter(g => g.enemies.includes('Void Corsair Reaver'));
            expect(reaver.length).toBeGreaterThan(0);
            reaver.forEach(g => expect(g.faction).toBe('corsairs'));
        });
    });

    test('galactic_nexus has a corsairs group and a syndicate group', () => {
        const factions = RANDOM_GROUPS.galactic_nexus.map(g => g.faction);
        expect(factions).toContain('corsairs');
        expect(factions).toContain('syndicate');
    });

    test('each location only uses enemies native to it or story/support enemies with no old location', () => {
        allGroups.forEach(g => g.enemies.forEach(name => {
            const e = enemies.find(x => x.name === name);
            if (e && e.locations.length > 0) expect(e.locations).toContain(g.loc);
        }));
    });
});

describe('ENCOUNTERS', () => {
    test('each entry has exactly one of enemies/waves, with known names', () => {
        Object.values(ENCOUNTERS).forEach(def => {
            expect(Boolean(def.enemies) !== Boolean(def.waves)).toBe(true);
            const names = def.enemies ?? def.waves.flat();
            names.forEach(n => expect(KNOWN_NAMES.has(n)).toBe(true));
            expect(FACTIONS).toContain(def.faction ?? null);
        });
    });

    test('the derelict and ambush entries match the brief', () => {
        expect(ENCOUNTERS.derelict_void_sentinel.enemies).toEqual(['Void Sentinel Alpha']);
        expect(ENCOUNTERS.derelict_void_sentinel.onLose).toBeUndefined();
        expect(ENCOUNTERS.ambush_corsairs).toMatchObject({ enemies: ['Void Corsair Reaver', 'Corsair Gunner'], faction: 'corsairs' });
        expect(ENCOUNTERS.ambush_federation).toMatchObject({ enemies: ['Federation Patrol Cruiser'], faction: 'federation' });
        expect(ENCOUNTERS.ambush_bounty_hunter).toMatchObject({ enemies: ['Void Corsair Bounty Hunter'], faction: 'corsairs' });
    });

    test('every entry carries its own key as its id', () => {
        Object.entries(ENCOUNTERS).forEach(([key, def]) => expect(def.id).toBe(key));
    });

    test('every entry has a non-empty enemies list or non-empty waves', () => {
        Object.values(ENCOUNTERS).forEach(def => {
            const waves = def.waves ?? [def.enemies];
            expect(waves.length).toBeGreaterThan(0);
            waves.forEach(wave => expect(wave.length).toBeGreaterThan(0));
        });
    });

    test('the four story fights keep their original enemy and add one or two group-mates', () => {
        const story = {
            act1_security_breach: 'Xenobot',
            act2_fed_hangar_ambush: 'Void Corsair Reaver',
            act2_cor_security_overload: 'Xenobot',
            act2_syn_radiation_purge: 'Xenobot'
        };
        Object.entries(story).forEach(([id, original]) => {
            const def = ENCOUNTERS[id];
            expect(def).toBeDefined();
            expect(typeof def.title).toBe('string');
            expect(def.title.length).toBeGreaterThan(0);
            expect(typeof def.briefing).toBe('string');
            expect(def.briefing.length).toBeGreaterThan(0);
            expect(def.enemies[0]).toBe(original);
            expect(def.enemies.length).toBeGreaterThanOrEqual(2);
            expect(def.enemies.length).toBeLessThanOrEqual(3);
        });
    });
});
