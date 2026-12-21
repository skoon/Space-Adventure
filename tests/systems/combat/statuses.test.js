/** @jest-environment node */
import {
    hasStatus, addStatus, removeStatus, tickUnit, dealStagger, applyStun, applyDelay
} from '../../../systems/combat/statuses.js';

const deepFreeze = (o) => {
    Object.values(o).forEach(v => { if (v && typeof v === 'object') deepFreeze(v); });
    return Object.freeze(o);
};
const enemy = (over = {}) => ({
    uid: 'e1', hp: 50, maxHp: 50, breakMax: 50, breakCurrent: 30, statuses: [],
    charge: null, intent: { kind: 'attack', label: 'Slash' }, ...over
});

describe('hasStatus / addStatus / removeStatus', () => {
    test('hasStatus finds a status by type', () => {
        const u = { statuses: [{ type: 'poison', damage: 3, duration: 2 }] };
        expect(hasStatus(u, 'poison')).toBe(true);
        expect(hasStatus(u, 'burn')).toBe(false);
    });
    test('addStatus appends a new status and returns a new unit', () => {
        const u = { statuses: [] };
        const r = addStatus(u, { type: 'poison', damage: 3, duration: 2 });
        expect(r).not.toBe(u);
        expect(r.statuses).toEqual([{ type: 'poison', damage: 3, duration: 2 }]);
        expect(u.statuses).toEqual([]);
    });
    test('addStatus ignores a second status of the same type', () => {
        const u = { statuses: [{ type: 'poison', damage: 3, duration: 2 }] };
        const r = addStatus(u, { type: 'poison', damage: 9, duration: 5 });
        expect(r.statuses).toEqual([{ type: 'poison', damage: 3, duration: 2 }]);
    });
    test('removeStatus drops all statuses of that type', () => {
        const u = { statuses: [{ type: 'poison', duration: 2 }, { type: 'regen', heal: 2, duration: 2 }] };
        expect(removeStatus(u, 'poison').statuses).toEqual([{ type: 'regen', heal: 2, duration: 2 }]);
        expect(u.statuses).toHaveLength(2);
    });
});

describe('tickUnit', () => {
    test('DoT damages before decrementing: burning 8 ticks three times then expires', () => {
        let u = { hp: 100, maxHp: 100, statuses: [{ type: 'burning', damage: 8, duration: 3 }] };
        for (const hp of [92, 84, 76]) { u = tickUnit(u).unit; expect(u.hp).toBe(hp); }
        expect(u.statuses).toEqual([]);
    });
    test('burn and burning tick the same', () => {
        const a = tickUnit({ hp: 50, maxHp: 50, statuses: [{ type: 'burn', damage: 5, duration: 2 }] });
        const b = tickUnit({ hp: 50, maxHp: 50, statuses: [{ type: 'burning', damage: 5, duration: 2 }] });
        expect(a.unit.hp).toBe(45);
        expect(b.unit.hp).toBe(45);
    });
    test('poison ticks and emits a status event with uid', () => {
        const r = tickUnit({ uid: 'u1', hp: 20, maxHp: 20, statuses: [{ type: 'poison', damage: 4, duration: 2 }] });
        expect(r.unit.hp).toBe(16);
        expect(r.events).toEqual([
            { type: 'status', uid: 'u1', status: 'poison', kind: 'damage', amount: 4 }
        ]);
    });
    test('DoT cannot take hp below 0', () => {
        const r = tickUnit({ hp: 3, maxHp: 20, statuses: [{ type: 'poison', damage: 10, duration: 2 }] });
        expect(r.unit.hp).toBe(0);
    });
    test('regen heals, capped at maxHp', () => {
        const r = tickUnit({ uid: 'u1', hp: 18, maxHp: 20, statuses: [{ type: 'regen', heal: 5, duration: 2 }] });
        expect(r.unit.hp).toBe(20);
        expect(r.events[0]).toEqual({ type: 'status', uid: 'u1', status: 'regen', kind: 'heal', amount: 2 });
    });
    test('expiry emits an event and removes the status', () => {
        const r = tickUnit({ uid: 'u1', hp: 20, maxHp: 20, statuses: [{ type: 'stunned', duration: 1 }] });
        expect(r.unit.statuses).toEqual([]);
        expect(r.events).toEqual([{ type: 'status', uid: 'u1', status: 'stunned', kind: 'expired' }]);
    });
    test('non-DoT statuses just count down', () => {
        const r = tickUnit({ hp: 20, maxHp: 20, statuses: [{ type: 'defenseBreak', value: 3, duration: 3 }] });
        expect(r.unit.statuses).toEqual([{ type: 'defenseBreak', value: 3, duration: 2 }]);
        expect(r.events).toEqual([]);
    });
});

describe('dealStagger', () => {
    test('multiplier scales the amount (floor)', () => {
        const r = dealStagger(enemy(), 10, 0.25);
        expect(r.enemy.breakCurrent).toBe(18);
        expect(r.broke).toBe(false);
        expect(r.interrupted).toBe(false);
    });
    test('break at 0 applies broken(2)+stunned(1), clears the charge, reports interrupt', () => {
        const e = enemy({ charge: { moveId: 'slam', roundsLeft: 1 } });
        const r = dealStagger(e, 25, 0.2);
        expect(r.broke).toBe(true);
        expect(r.interrupted).toBe(true);
        expect(r.enemy.charge).toBeNull();
        expect(r.enemy.breakCurrent).toBe(0);
        expect(r.enemy.statuses).toEqual(expect.arrayContaining([
            { type: 'broken', duration: 2 }, { type: 'stunned', duration: 1 }
        ]));
        expect(r.enemy.intent).toEqual({ kind: 'stunned', label: 'Stunned' });
    });
    test('break without a charge is not an interrupt', () => {
        const r = dealStagger(enemy(), 100, 0);
        expect(r.broke).toBe(true);
        expect(r.interrupted).toBe(false);
    });
    test('no stagger while broken', () => {
        const e = enemy({ breakCurrent: 0, statuses: [{ type: 'broken', duration: 2 }] });
        const r = dealStagger(e, 50, 1);
        expect(r.broke).toBe(false);
        expect(r.enemy).toEqual(e);
    });
});

describe('Broken lifecycle', () => {
    test('Broken lasts through the next round, then the gauge refills', () => {
        const broke = dealStagger(enemy(), 100, 0).enemy;
        const t1 = tickUnit(broke);
        expect(t1.unit.statuses).toEqual([{ type: 'broken', duration: 1 }]);
        expect(t1.unit.breakCurrent).toBe(0);
        expect(t1.events.some(e => e.type === 'break')).toBe(false);

        const t2 = tickUnit(t1.unit);
        expect(t2.unit.statuses).toEqual([]);
        expect(t2.unit.breakCurrent).toBe(t2.unit.breakMax);
        expect(t2.events).toContainEqual({ type: 'break', uid: 'e1', recovered: true });
    });
});

describe('applyStun / applyDelay', () => {
    test('applyStun cancels intent and charge and reports the interrupt', () => {
        const e = enemy({ charge: { moveId: 'slam', roundsLeft: 2 } });
        const r = applyStun(e);
        expect(r.interrupted).toBe(true);
        expect(r.enemy.charge).toBeNull();
        expect(r.enemy.intent).toEqual({ kind: 'stunned', label: 'Stunned' });
        expect(r.enemy.statuses).toEqual([{ type: 'stunned', duration: 1 }]);
    });
    test('applyStun without a charge is not an interrupt', () => {
        expect(applyStun(enemy()).interrupted).toBe(false);
    });
    test('applyDelay adds delayed(1) and keeps intent and charge', () => {
        const e = enemy({ charge: { moveId: 'slam', roundsLeft: 2 } });
        const r = applyDelay(e);
        expect(r.statuses).toEqual([{ type: 'delayed', duration: 1 }]);
        expect(r.intent).toEqual(e.intent);
        expect(r.charge).toEqual(e.charge);
    });
});

describe('purity', () => {
    test('does not mutate input', () => {
        const e = deepFreeze(enemy({
            charge: { moveId: 'slam', roundsLeft: 1 },
            statuses: [{ type: 'burning', damage: 2, duration: 2 }]
        }));
        expect(() => {
            tickUnit(e); dealStagger(e, 100, 0); applyStun(e); applyDelay(e);
            addStatus(e, { type: 'poison', duration: 1 }); removeStatus(e, 'burning');
        }).not.toThrow();
    });
});
