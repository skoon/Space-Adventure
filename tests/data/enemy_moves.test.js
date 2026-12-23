/** @jest-environment node */
import { enemies, bosses } from '../../data/enemies.js';
import { MOVE_KINDS, TARGET_RULES } from '../../systems/combat/intents.js';

const ROLES = ['brute', 'striker', 'support', 'controller', 'boss'];
const allTemplates = [...enemies, ...bosses].map(t => [t.name, t]);
const byName = name => allTemplates.find(([n]) => n === name)[1];

test.each(allTemplates)('%s has a role and valid moves', (name, t) => {
  expect(ROLES).toContain(t.role);
  expect(t.moves.length).toBeGreaterThan(0);
  expect(new Set(t.moves.map(m => m.id)).size).toBe(t.moves.length);
  for (const m of t.moves) {
    expect(typeof m.label).toBe('string');
    expect(MOVE_KINDS).toContain(m.kind);
    expect(TARGET_RULES).toContain(m.target);
    if (m.kind === 'heavy') expect(m.chargeRounds).toBeGreaterThanOrEqual(1);
    if (m.kind === 'multi') expect(m.hits).toBeGreaterThanOrEqual(2);
    if (['support', 'debuff', 'guard'].includes(m.kind)) expect(m.effect).toBeDefined();
  }
});

const CONDITIONS = ['allyHpBelow', 'selfHpBelow', 'playerStatus'];

test.each(allTemplates)('%s only uses conditions the engine knows, and a once-only move has one', (name, t) => {
  for (const m of t.moves) {
    if (m.once) expect(m.when).toBeDefined();
    if (m.when) {
      expect(Object.keys(m.when)).toHaveLength(1);
      expect(CONDITIONS).toContain(Object.keys(m.when)[0]);
    }
  }
});

test('the Hulk and the Stalker power up once below half health, and the Drake shatters a frozen player', () => {
  const move = (name, id) => byName(name).moves.find(m => m.id === id);
  expect(move('Ashen Hulk', 'molten_rage')).toMatchObject({
    kind: 'attack', multiplier: 1.4, target: 'player', once: true, when: { selfHpBelow: 0.5 }, effect: { attackBuff: 6 } });
  expect(move('Void Stalker', 'void_charge')).toMatchObject({
    kind: 'attack', multiplier: 1.5, target: 'player', once: true, when: { selfHpBelow: 0.5 }, effect: { attackBuff: 8 } });
  expect(move('Cryo Drake', 'shatter_strike')).toMatchObject({
    kind: 'attack', multiplier: 2.0, target: 'player', when: { playerStatus: 'frozen' } });
});

test.each([['Xenobot', 'overcharge_beam'], ['Void Corsair Reaver', 'boarding_rush']])(
  '%s warns one round ahead of its big hit', (name, id) => {
    expect(byName(name).moves.find(m => m.id === id)).toMatchObject({
      kind: 'heavy', multiplier: 2.2, chargeRounds: 1, target: 'player', weight: 2 });
  });

test.each(allTemplates)('%s has at least one damaging move', (name, t) => {
  expect(t.moves.some(m => ['attack', 'multi', 'heavy'].includes(m.kind))).toBe(true);
});

test.each(allTemplates.filter(([, t]) => t.role === 'brute' || t.role === 'boss'))(
  '%s has a heavy move', (name, t) => {
    expect(t.moves.some(m => m.kind === 'heavy')).toBe(true);
  });

test('quirks are data', () => {
  expect(byName('Ashen Hulk').resistances).toEqual({ Thermal: 0.5, Plasma: 0.5, Cryo: 1.5 });
  expect(byName('Eldritch Shade').evasion).toEqual({ Physical: 0.9 });
  expect(byName('Magma Elemental').onDeath).toEqual({
    damage: 15, target: 'player', applyStatus: { type: 'burn', damage: 8, duration: 2 }
  });
  const bite = byName('Cryo Drake').moves.find(m => m.id === 'freezing_bite');
  expect(bite).toMatchObject({ kind: 'attack', multiplier: 1.5, weight: 1,
    effect: { applyStatus: { type: 'frozen', duration: 1 } } });
  const parasite = byName('Frost parasite').moves.find(m => m.kind === 'debuff');
  expect(parasite.effect).toEqual({ apDrain: 1 });
  const sentinel = byName('Security Sentinel').moves.find(m => m.kind === 'debuff');
  expect(sentinel.effect).toEqual({ momentumDrain: 2, stripDefenseBoost: 10 });
  expect(bosses[2].phases[0].hiddenIntent).toBe(true);
  // Heavy multipliers carried over from the retired specialAttacks.
  const heavies = bosses.map(b => b.moves.filter(m => m.kind === 'heavy').map(m => [m.id, m.multiplier, m.chargeRounds]));
  expect(heavies).toEqual([
    [['annihilation_beam', 2.0, 1]],
    [['devour', 1.5, 1]],
    [['void_strike', 1.8, 1]],
    [['gravitational_collapse', 1.8, 1]]
  ]);
  for (const b of bosses) expect(b).not.toHaveProperty('specialAttacks');
});

test('surrender flag is on human enemies', () => {
  for (const n of ['Void Corsair Reaver', 'Void Corsair Raider', 'Corsair Gunner', 'Corsair Medic', 'Void Corsair Bounty Hunter']) {
    expect(byName(n).surrender).toBe(true);
  }
});

test('new enemies exist with locations: []', () => {
  const expected = {
    'Repair Drone': [40, 8, 3, 'support'],
    'Corsair Gunner': [50, 14, 3, 'striker'],
    'Corsair Medic': [45, 9, 3, 'support'],
    'Federation Patrol Cruiser': [80, 12, 7, 'brute'],
    'Void Corsair Bounty Hunter': [90, 16, 5, 'striker']
  };
  for (const [name, [hp, attack, defense, role]] of Object.entries(expected)) {
    const t = byName(name);
    expect(t).toMatchObject({ hp, attack, defense, role, locations: [] });
    expect(t.drops.length).toBeGreaterThan(0);
  }
  expect(byName('Repair Drone').moves[0]).toMatchObject({
    kind: 'support', target: 'allyLowestHp', when: { allyHpBelow: 0.5 }, effect: { heal: 0.2 } });
  expect(byName('Corsair Gunner').moves.find(m => m.kind === 'multi')).toMatchObject({ hits: 3, multiplier: 0.45 });
});
