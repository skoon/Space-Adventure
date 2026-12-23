/** @jest-environment node */
import { formatEvent } from '../../systems/combat-log.js';

const combat = {
    enemies: [{ uid: 'e1', name: 'Grunt' }, { uid: 'e2', name: 'Magma' }],
    companion: { id: 'vance', name: 'Vance' }
};
const fmt = (event, c = combat) => formatEvent(event, c);

const SAMPLES = [
    { type: 'hit', source: 'player', target: 'e1', amount: 12, crit: false },
    { type: 'miss', source: 'player', target: 'e1' },
    { type: 'evade', target: 'player', uid: 'e1' },
    { type: 'block', target: 'player', uid: 'e1' },
    { type: 'break', uid: 'e1' },
    { type: 'interrupt', uid: 'e1' },
    { type: 'status', uid: 'e1', status: 'stunned', kind: 'applied' },
    { type: 'heal', target: 'player', amount: 8 },
    { type: 'momentum', amount: 1, source: 'hit' },
    { type: 'charge', uid: 'e1', roundsLeft: 1 },
    { type: 'empower', uid: 'e1', amount: 6 },
    { type: 'intent', uid: 'e1', target: { side: 'companion' } },
    { type: 'defeated', uid: 'e1', name: 'Grunt' },
    { type: 'surrender', uid: 'e1', option: 'spare' },
    { type: 'line', speaker: 'Reaver', text: 'You will pay.' },
    { type: 'roll', attribute: 'charisma', dc: 12, d20: 9, total: 12, success: true },
    { type: 'phase', uid: 'e1', phaseIndex: 1, name: 'Enraged', msg: 'It goes into a frenzy!' },
    { type: 'wave', index: 1, enemies: ['Grunt', 'Magma'] },
    { type: 'oxygen', oxygen: 3, damage: 0 },
    { type: 'itemUsed', item: 'Medkit' },
    { type: 'companionDowned' },
    { type: 'saved', uid: 'e1' },
    { type: 'glitch', damage: 10 },
    { type: 'choice', kind: 'offer', option: 'accept' },
    { type: 'win' },
    { type: 'lose' }
];

describe('formatEvent', () => {
    test('every event type in the closed list formats to a non-empty string or null', () => {
        const types = SAMPLES.map(s => s.type);
        expect(new Set(types).size).toBe(26);
        SAMPLES.forEach(sample => {
            const text = fmt(sample);
            expect(text === null || (typeof text === 'string' && text.length > 0)).toBe(true);
        });
    });

    test('unknown event type throws', () => {
        expect(() => fmt({ type: 'explode' })).toThrow(/Unknown combat event type: explode/);
    });

    test('an event naming a unit that is not in the fight throws', () => {
        expect(() => fmt({ type: 'interrupt', uid: 'e9' })).toThrow(/Unknown combat unit: e9/);
    });

    test('hit names units: the player is You/you, the companion by name, enemies by name', () => {
        expect(fmt({ type: 'hit', source: 'player', target: 'e1', amount: 12 })).toBe('You hit Grunt for 12.');
        expect(fmt({ type: 'hit', source: 'e1', target: 'player', amount: 7 })).toBe('Grunt hits you for 7.');
        expect(fmt({ type: 'hit', source: 'companion', target: 'e2', amount: 5, crit: false })).toBe('Vance hits Magma for 5.');
        expect(fmt({ type: 'hit', source: 'e1', target: 'companion', amount: 4 })).toBe('Grunt hits Vance for 4.');
    });

    test('hit variants: critical and death blast', () => {
        expect(fmt({ type: 'hit', source: 'player', target: 'e1', amount: 24, crit: true })).toBe('You hit Grunt for 24 (critical!).');
        expect(fmt({ type: 'hit', source: 'e2', target: 'player', amount: 15, onDeath: true }))
            .toBe("Magma's death blast hits you for 15.");
    });

    test('miss', () => {
        expect(fmt({ type: 'miss', source: 'player', target: 'e1' })).toBe('You miss Grunt.');
        expect(fmt({ type: 'miss', source: 'companion', target: 'e1' })).toBe('Vance misses Grunt.');
    });

    test('evade: dodge, passive and companion', () => {
        expect(fmt({ type: 'evade', target: 'player', uid: 'e1', source: 'dodge' })).toBe("You dodge Grunt's attack.");
        expect(fmt({ type: 'evade', target: 'player', uid: 'e1', passive: true })).toBe("You slip past Grunt's attack.");
        expect(fmt({ type: 'evade', target: 'player', uid: 'e1' })).toBe("You dodge Grunt's attack.");
        expect(fmt({ type: 'evade', target: 'companion', uid: 'e1' })).toBe("Vance dodges Grunt's attack.");
    });

    test('block, break, interrupt', () => {
        expect(fmt({ type: 'block', target: 'player', uid: 'e1' })).toBe("You block Grunt's attack.");
        expect(fmt({ type: 'break', uid: 'e1' })).toBe('Grunt is broken!');
        expect(fmt({ type: 'break', uid: 'e1', recovered: true })).toBe('Grunt recovers from being broken.');
        expect(fmt({ type: 'interrupt', uid: 'e1' })).toBe("Grunt's attack is interrupted!");
    });

    test('status: applied, expired, damage and heal kinds', () => {
        expect(fmt({ type: 'status', uid: 'e1', status: 'stunned', kind: 'applied' })).toBe('Grunt is now stunned.');
        expect(fmt({ type: 'status', uid: 'player', status: 'burn', kind: 'applied' })).toBe('You are now burn.');
        expect(fmt({ type: 'status', uid: 'player', status: 'defenseBoost', kind: 'expired' })).toBe('Defense boost fades from you.');
        expect(fmt({ type: 'status', uid: 'e1', status: 'poison', kind: 'damage', amount: 4 })).toBe('Grunt takes 4 poison damage.');
        expect(fmt({ type: 'status', uid: 'player', status: 'regen', kind: 'heal', amount: 3 })).toBe('You recover 3 HP from regen.');
        expect(() => fmt({ type: 'status', uid: 'e1', status: 'x', kind: 'weird' })).toThrow(/Unknown status event kind: weird/);
    });

    test('heal: plain, sourced and unit healers', () => {
        expect(fmt({ type: 'heal', target: 'player', amount: 8 })).toBe('You recover 8 HP.');
        expect(fmt({ type: 'heal', target: 'player', amount: 5, source: 'turnRegen' })).toBe('Regeneration: you recover 5 HP.');
        expect(fmt({ type: 'heal', target: 'player', amount: 6, source: 'emergency' })).toBe('Emergency nanites: you recover 6 HP.');
        expect(fmt({ type: 'heal', source: 'companion', target: 'player', amount: 20 })).toBe('Vance heals you for 20.');
        expect(fmt({ type: 'heal', source: 'e1', target: 'e2', amount: 9 })).toBe('Grunt heals Magma for 9.');
    });

    test('momentum: gain, spend and drain', () => {
        expect(fmt({ type: 'momentum', amount: 1, source: 'hit' })).toBe('+1 Momentum (hit).');
        expect(fmt({ type: 'momentum', amount: 2, source: 'interrupt' })).toBe('+2 Momentum (interrupt).');
        expect(fmt({ type: 'momentum', amount: -3, source: 'spend' })).toBe('-3 Momentum (spent).');
        expect(fmt({ type: 'momentum', amount: -2, source: 'drain' })).toBe('-2 Momentum (drained).');
        expect(fmt({ type: 'momentum', amount: -1, source: 'solarRadiation' })).toBe('-1 Momentum (solar radiation).');
    });

    test('charge', () => {
        expect(fmt({ type: 'charge', uid: 'e1', roundsLeft: 1 })).toBe('Grunt is charging a heavy attack (1 round left).');
        expect(fmt({ type: 'charge', uid: 'e1', roundsLeft: 2 })).toBe('Grunt is charging a heavy attack (2 rounds left).');
        expect(fmt({ type: 'charge', uid: 'e1', roundsLeft: 0 })).toBe('Grunt finishes charging!');
    });

    test('intent redirected by a taunt', () => {
        expect(fmt({ type: 'intent', uid: 'e1', target: { side: 'companion' } })).toBe('Vance taunts Grunt, drawing its attack.');
        expect(fmt({ type: 'intent', uid: 'e1', target: { side: 'player' } })).toBe('Grunt turns on you.');
    });

    test('defeated, surrender options, interrogate result', () => {
        expect(fmt({ type: 'defeated', uid: 'e1', name: 'Grunt' })).toBe('Grunt is defeated!');
        expect(fmt({ type: 'surrender', uid: 'e1', option: 'spare' })).toBe('You spare Grunt.');
        expect(fmt({ type: 'surrender', uid: 'e1', option: 'execute' })).toBe('You execute Grunt.');
        expect(fmt({ type: 'surrender', uid: 'e1', option: 'interrogate', success: true })).toMatch(/Grunt.*talks/);
        expect(fmt({ type: 'surrender', uid: 'e1', option: 'interrogate', success: false })).toMatch(/Grunt .*escapes/);
        expect(() => fmt({ type: 'surrender', uid: 'e1', option: 'bribe' })).toThrow(/Unknown surrender option: bribe/);
    });

    test('line uses the companion name when the speaker is the companion id', () => {
        expect(fmt({ type: 'line', speaker: 'Reaver', text: 'You will pay.' })).toBe('Reaver: "You will pay."');
        expect(fmt({ type: 'line', speaker: 'vance', text: 'Behind me!' })).toBe('Vance: "Behind me!"');
    });

    test('roll', () => {
        expect(fmt({ type: 'roll', attribute: 'charisma', dc: 12, d20: 9, total: 12, success: true }))
            .toBe('Charisma check (DC 12): rolled 9, total 12. Success.');
        expect(fmt({ type: 'roll', attribute: 'strength', dc: 14, d20: 3, total: 5, success: false }))
            .toBe('Strength check (DC 14): rolled 3, total 5. Failure.');
    });

    test('empower names the enemy and how much stronger it is', () => {
        expect(fmt({ type: 'empower', uid: 'e1', amount: 6 })).toBe("Grunt's attack rises by 6.");
    });

    test('phase, wave, oxygen, itemUsed', () => {
        expect(fmt({ type: 'phase', uid: 'e1', phaseIndex: 1, name: 'Enraged', msg: 'It goes into a frenzy!' }))
            .toBe('Grunt enters its Enraged phase. It goes into a frenzy!');
        expect(fmt({ type: 'wave', index: 1, enemies: ['Grunt', 'Magma'] })).toBe('Wave 2: Grunt, Magma arrive.');
        expect(fmt({ type: 'oxygen', oxygen: 3, damage: 0 })).toBe('Oxygen remaining: 3.');
        expect(fmt({ type: 'oxygen', oxygen: 0, damage: 10 })).toBe('Out of oxygen! You take 10 damage.');
        expect(fmt({ type: 'itemUsed', item: 'Medkit' })).toBe('You use Medkit.');
    });

    test('companionDowned, saved, glitch, choice, win, lose', () => {
        expect(fmt({ type: 'companionDowned' })).toBe('Vance is down!');
        expect(fmt({ type: 'saved', uid: 'e1' })).toBe("You turn Grunt's attack away from Vance.");
        expect(fmt({ type: 'glitch', damage: 10 })).toBe('Cybernetic glitch! You take 10 damage and lose 1 AP.');
        expect(fmt({ type: 'choice', kind: 'offer', option: 'accept' })).toBe('You accept the offer.');
        expect(fmt({ type: 'choice', kind: 'offer', option: 'decline' })).toBe('You decline the offer.');
        expect(fmt({ type: 'win' })).toBe('Victory!');
        expect(fmt({ type: 'lose' })).toBe('You have fallen.');
    });

    test('companion events need a companion in the fight', () => {
        expect(() => fmt({ type: 'companionDowned' }, { enemies: combat.enemies, companion: null })).toThrow(/companion/i);
    });
});

describe('formatEvent on real engine output', () => {
    const { createCombat, applyPlayerAction, endPlayerTurn, resolveChoice, getAvailableActions, CombatActionError } =
        jest.requireActual('../../systems/combat/engine.js');
    const { enemies, bosses } = jest.requireActual('../../data/enemies.js');
    const { items } = jest.requireActual('../../data/items.js');
    const { COMPANIONS } = jest.requireActual('../../data/companions.js');
    const { seededRng } = jest.requireActual('../helpers/rng.js');

    const ctxFor = (role, over = {}) => ({
        role, level: 3,
        attributes: { strength: 12, agility: 12, intelligence: 12, charisma: 12 },
        player: { hp: 400, maxHp: 400, attack: 30, defense: 8, maxAp: 3, critChance: 0.2, critMultiplierBonus: 0,
            evasion: 0.1, damageReduction: 0, damageType: 'Physical' },
        passives: {}, skills: [], specs: [],
        cybernetics: { reflexBoosters: false, targetingMatrix: false, targetLock: false, neuralOverdrive: false,
            naniteShielding: false, overcharge: false },
        instability: 20, difficulty: { enemyHpModifier: 1, enemyDmgModifier: 1 }, hazardLevel: 2,
        environment: null, oxygen: null, scannerLevel: 0, standing: {}, credits: 500,
        companion: { id: 'vance', name: 'Vance', level: 2, abilityValue: 8, combat: COMPANIONS.vance.combat },
        inventory: { 'Nano Stimpack': 3, 'Frag Grenade': 3 },
        data: { enemies, bosses, items },
        ...over
    });

    // Plays a fight with a seeded random policy, formatting every event against all enemies seen so far.
    function play(def, ctx, seed, maxSteps = 80) {
        const rng = seededRng(seed);
        const seen = new Map();
        const texts = [];
        const types = new Set();
        const take = ({ combat, events }) => {
            combat.enemies.forEach(e => seen.set(e.uid, e));
            events.forEach(event => {
                types.add(event.type);
                const text = formatEvent(event, { ...combat, enemies: [...seen.values()] });
                expect(typeof text).toBe('string');
                texts.push(text);
            });
            return combat;
        };
        let combat = take(createCombat(def, ctx, rng));
        for (let i = 0; i < maxSteps && !combat.outcome; i++) {
            if (combat.pendingChoice) {
                combat = take(resolveChoice(combat, combat.pendingChoice.options[0], ctx, rng));
                continue;
            }
            const usable = getAvailableActions(combat, ctx).filter(a => a.enabled);
            if (usable.length === 0 || rng() < 0.25) {
                combat = take(endPlayerTurn(combat, ctx, rng));
                continue;
            }
            try {
                combat = take(applyPlayerAction(combat, { id: usable[Math.floor(rng() * usable.length)].id }, ctx, rng));
            } catch (error) {
                if (!(error instanceof CombatActionError)) throw error;
                combat = take(endPlayerTurn(combat, ctx, rng));
            }
        }
        return { texts, types };
    }

    test('seeded multi-round fights across roles and groups format every event to a string', () => {
        const defs = [
            { id: 'a', enemies: ['Xenobot', 'Xenobot', 'Repair Drone'], faction: null },
            { id: 'b', enemies: ['Cryo Drake', 'Frost parasite'], faction: null },
            { id: 'c', enemies: ['Magma Elemental', 'Magma Elemental'], faction: null },
            { id: 'd', enemies: ['Void Corsair Reaver', 'Corsair Gunner', 'Corsair Medic'], faction: 'corsairs' },
            { id: 'e', enemies: ['Void Sentinel Alpha'], faction: null },
            { id: 'f', waves: [['Nano Swarm'], ['Void Stalker']], faction: null }
        ];
        const roles = ['Warrior', 'Rogue', 'Scientist'];
        const allTypes = new Set();
        let fights = 0;
        defs.forEach((def, d) => roles.forEach((role, r) => [1, 2].forEach(seed => {
            const { types } = play(def, ctxFor(role), d * 100 + r * 10 + seed);
            types.forEach(t => allTypes.add(t));
            fights += 1;
        })));
        expect(fights).toBe(36);
        ['hit', 'defeated', 'momentum'].forEach(t => expect(allTypes.has(t)).toBe(true));
    });

    test('hitting a frozen enemy with Physical damage emits a shatter that formats', () => {
        const ctx = ctxFor('Warrior', { companion: null });
        const rng = seededRng(7);
        const { combat } = createCombat({ id: 'x', enemies: ['Xenobot'], faction: null }, ctx, rng);
        const frozen = JSON.parse(JSON.stringify(combat));
        frozen.enemies[0].statuses.push({ type: 'frozen', duration: 3 });
        const res = applyPlayerAction(frozen, { id: 'attack' }, ctx, rng);
        const shatter = res.events.find(e => e.type === 'status' && e.kind === 'shatter');
        expect(shatter).toEqual({ type: 'status', uid: 'e1', status: 'frozen', kind: 'shatter' });
        expect(formatEvent(shatter, frozen)).toBe('Xenobot is shattered!');
    });
});
