/** @jest-environment node */
import {
    MAX_MOMENTUM, MOMENTUM_GAINS, ONCE_PER_ROUND,
    maxMomentum, startingMomentum, gainMomentum, momentumCost
} from '../../../systems/combat/momentum.js';

const deepFreeze = (o) => {
    Object.values(o).forEach(v => { if (v && typeof v === 'object') deepFreeze(v); });
    return Object.freeze(o);
};
const ctx = (passives = {}, cybernetics = {}) => ({ passives, cybernetics });
const mkPlayer = (momentum = 0, roundFlags = {}, stance = 'Balanced') =>
    ({ momentum, roundFlags: { ...roundFlags }, stance });

test('constants match the spec', () => {
    expect(MAX_MOMENTUM).toBe(5);
    expect(MOMENTUM_GAINS).toEqual({ hit: 1, interrupt: 2, kill: 2, assist: 1, readDefense: 1, vanguardBlock: 1, berserkerCrit: 1, siphon: 1, fleetingShadow: 1 });
    expect(ONCE_PER_ROUND).toEqual(['assist', 'readDefense', 'siphon']);
});

test('gains cap at max', () => {
    const r = gainMomentum(mkPlayer(4), 'kill', ctx());
    expect(r.player.momentum).toBe(5);
    expect(r.gained).toBe(1);
});

test('gain at max gains 0', () => {
    expect(gainMomentum(mkPlayer(5), 'hit', ctx()).gained).toBe(0);
});

test('gain uses the raised cap with energymatrix', () => {
    const r = gainMomentum(mkPlayer(5), 'hit', ctx({ maxMomentumBonus: 1 }));
    expect(r.player.momentum).toBe(6);
    expect(r.gained).toBe(1);
});

test('gain respects Support Overclock cap', () => {
    const r = gainMomentum(mkPlayer(4, {}, 'Support Overclock'), 'kill', ctx());
    expect(r.player.momentum).toBe(4);
    expect(r.gained).toBe(0);
});

test.each(['assist', 'readDefense', 'siphon'])('%s counts once per round', (source) => {
    const first = gainMomentum(mkPlayer(0), source, ctx());
    expect(first.gained).toBe(1);
    expect(first.player.roundFlags[source]).toBe(true);
    const second = gainMomentum(first.player, source, ctx());
    expect(second.gained).toBe(0);
    expect(second.player.momentum).toBe(1);
});

test('a once-per-round source at the cap gains 0', () => {
    const r = gainMomentum(mkPlayer(5, {}), 'assist', ctx());
    expect(r.gained).toBe(0);
});

test('repeatable sources are not flagged', () => {
    const a = gainMomentum(mkPlayer(0), 'hit', ctx());
    const b = gainMomentum(a.player, 'hit', ctx());
    expect(b.player.momentum).toBe(2);
    expect(b.player.roundFlags.hit).toBeUndefined();
});

test('unknown source throws', () => {
    expect(() => gainMomentum(mkPlayer(0), 'bogus', ctx())).toThrow(/bogus/);
});

test('does not mutate inputs', () => {
    const p = deepFreeze(mkPlayer(1));
    const c = deepFreeze(ctx());
    expect(() => gainMomentum(p, 'assist', c)).not.toThrow();
    expect(p.momentum).toBe(1);
});

test('max: 5, 6 with energymatrix, 4 in Support Overclock', () => {
    expect(maxMomentum(ctx(), 'Balanced')).toBe(5);
    expect(maxMomentum(ctx({ maxMomentumBonus: 1 }), 'Balanced')).toBe(6);
    expect(maxMomentum(ctx(), 'Support Overclock')).toBe(4);
    expect(maxMomentum(ctx({ maxMomentumBonus: 1 }), 'Support Overclock')).toBe(5);
});

test('starting momentum 1 with energymatrix, else 0', () => {
    expect(startingMomentum(ctx({ startMomentum: 1 }))).toBe(1);
    expect(startingMomentum(ctx({ startMomentum: 0 }))).toBe(0);
    expect(startingMomentum(ctx())).toBe(0);
});

test('Overcharge: 3→2, 1→1, 0→0', () => {
    const oc = ctx({}, { overcharge: true });
    expect(momentumCost({ momentum: 3 }, oc)).toBe(2);
    expect(momentumCost({ momentum: 1 }, oc)).toBe(1);
    expect(momentumCost({ momentum: 0 }, oc)).toBe(0);
});

test('without Overcharge the cost is unchanged', () => {
    expect(momentumCost({ momentum: 3 }, ctx())).toBe(3);
});
