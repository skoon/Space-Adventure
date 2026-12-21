/** @jest-environment node */
import { getStatusIcon } from '../../systems/ui/status-icons.js';
import { COMBAT_ACTIONS } from '../../data/class-kits.js';
import { enemies, bosses } from '../../data/enemies.js';
import { items } from '../../data/items.js';
import { ENCOUNTERS } from '../../data/encounters.js';

// Statuses the engine (systems/combat/) creates itself: Block and Dodge, companion and synergy shields,
// enemy AP drain and freeze, break / stun / Stasis delay, enemy guard, regen ticks, and the weapon and
// Disruption-stance elements.
const ENGINE_STATUSES = [
    'blocking', 'evade', 'defenseBoost', 'apDrained', 'frozen', 'broken', 'stunned', 'delayed', 'guard', 'regen',
    'burning', 'electrified', 'melted'
];
const STATUS_KEYS = ['applyStatus', 'allyStatus', 'applyStatusAll'];

// Every status type that data can hand the engine (class kits, items, enemy moves and death effects, encounters).
function statusTypesIn(value, found = new Set()) {
    if (Array.isArray(value)) {
        value.forEach(entry => statusTypesIn(entry, found));
    } else if (value && typeof value === 'object') {
        Object.entries(value).forEach(([key, entry]) => {
            if (STATUS_KEYS.includes(key)) found.add(typeof entry === 'string' ? entry.toLowerCase() : entry.type);
            statusTypesIn(entry, found);
        });
    }
    return found;
}

describe('getStatusIcon', () => {
    test('every status the engine can apply has an icon', () => {
        const types = statusTypesIn([COMBAT_ACTIONS, items, enemies, bosses, ENCOUNTERS], new Set(ENGINE_STATUSES));
        expect(types.size).toBeGreaterThan(ENGINE_STATUSES.length);
        types.forEach(type => {
            const icon = getStatusIcon(type);
            expect(typeof icon).toBe('string');
            expect(icon.length).toBeGreaterThan(0);
        });
    });

    test('the old combat screen icons carry over', () => {
        expect(getStatusIcon('blocking')).toBe('🛡️');
        expect(getStatusIcon('defenseBoost')).toBe('🔰');
        expect(getStatusIcon('poison')).toBe('☠️');
        expect(getStatusIcon('burning')).toBe('🔥');
        expect(getStatusIcon('frozen')).toBe('❄️');
        expect(getStatusIcon('broken')).toBe('💥');
        expect(getStatusIcon('defenseBreak')).toBe('⚠️');
    });

    test('an unknown status type throws instead of showing a placeholder', () => {
        expect(() => getStatusIcon('nonsense')).toThrow('Unknown status type: nonsense');
        expect(() => getStatusIcon(undefined)).toThrow('Unknown status type: undefined');
    });
});
