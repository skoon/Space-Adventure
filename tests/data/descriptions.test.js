/**
 * Player-facing descriptions must match the tactical combat engine (spec section 6.7):
 * specials cost Momentum, and Energy survives only as the out-of-combat Max Energy stat.
 */
import { SKILL_TREES, SPECIALIZATION_TREES } from '../../systems/skills.js';
import { initCybernetics, getActiveSynergies } from '../../systems/cybernetics.js';
import { COMPANIONS } from '../../data/companions.js';
import { IMPLANTS, MODS } from '../../data/cybernetics.js';
import { COMBAT_ACTIONS } from '../../data/class-kits.js';

const SKILLS = Object.values(SKILL_TREES).flat();
const SPECS = Object.values(SPECIALIZATION_TREES).flat();

function node(id) {
    const found = [...SKILLS, ...SPECS].find(n => n.id === id);
    if (!found) throw new Error(`No skill or specialization with id ${id}`);
    return found;
}

const mentionsCombatEnergy = (text) => /\benergy\b/i.test(text.replace(/Max Energy/g, ''));

const DESCRIPTIONS = [
    ...SKILLS.map(n => [n.id, n.description]),
    ...SPECS.map(n => [n.id, n.description]),
    ...Object.values(COMPANIONS).map(c => [c.id, c.abilityDesc])
];

function allSynergies() {
    const state = {
        character: {
            cybernetics: { head: 'targeting_matrix', arms: 'reflex_boosters', torso: 'subdermal_plating', nervous: 'synaptic_accelerator' }
        }
    };
    initCybernetics({ state, ui: { addLog: jest.fn(), updateUI: jest.fn() } });
    const synergies = getActiveSynergies();
    if (synergies.length !== 4) throw new Error(`Expected all 4 synergies, got ${synergies.length}`);
    return Object.fromEntries(synergies.map(s => [s.id, s.description]));
}

describe('skill and specialization descriptions', () => {
    test('Energy Siphon describes its Momentum bonus', () => {
        const { description } = node('spec_energy_siphon');
        expect(description).toMatch(/Momentum/);
        expect(mentionsCombatEnergy(description)).toBe(false);
    });

    test('Emergency Nanites heals 40 HP below 20% HP, and grants no shield', () => {
        const { description } = node('spec_emergency_nanites');
        expect(description).toMatch(/40 HP/);
        expect(description).toMatch(/below 20%/);
        expect(description).not.toMatch(/Shield/i);
    });

    test('Energy Matrix describes its Momentum bonus', () => {
        const { description } = node('sci_energymatrix');
        expect(description).toMatch(/Momentum/);
        expect(mentionsCombatEnergy(description)).toBe(false);
    });

    test.each(DESCRIPTIONS)('%s does not use Energy in combat', (id, description) => {
        expect(typeof description).toBe('string');
        expect(mentionsCombatEnergy(description)).toBe(false);
    });

    const unlockable = Object.entries(COMBAT_ACTIONS).filter(([, def]) => def.requires);
    test.each(unlockable)('%s states its AP and Momentum cost', (actionId, def) => {
        const { description } = node(def.requires.skill || def.requires.spec);
        expect(description).toContain(`${def.ap} AP`);
        expect(description).toContain(`${def.momentum} Momentum`);
    });
});

describe('companion descriptions', () => {
    test.each(Object.keys(COMPANIONS))('%s describes its role on the field, with no cooldown', (id) => {
        const companion = COMPANIONS[id];
        expect(companion.abilityDesc).not.toMatch(/cooldown/i);
        expect(companion).not.toHaveProperty('cooldown');
    });
});

describe('implant and synergy descriptions', () => {
    test('Sub-dermal Plating is a flat 10% damage reduction', () => {
        expect(IMPLANTS.subdermal_plating.description).toMatch(/10%/);
        expect(mentionsCombatEnergy(IMPLANTS.subdermal_plating.description)).toBe(false);
    });

    test('Synaptic Accelerator gives 5% evasion', () => {
        expect(IMPLANTS.synaptic_accelerator.description).toMatch(/5%/);
        expect(IMPLANTS.synaptic_accelerator.description).toMatch(/evade/i);
    });

    test('Cybernetic Overcharge lowers Momentum costs; no synergy uses Energy in combat', () => {
        const synergies = allSynergies();
        expect(synergies.cybernetic_overcharge).toMatch(/Momentum/);
        Object.values(synergies).forEach(text => expect(mentionsCombatEnergy(text)).toBe(false));
    });

    test('no implant or mod chip uses Energy in combat', () => {
        [...Object.values(IMPLANTS), ...Object.values(MODS)].forEach(({ description }) => {
            expect(mentionsCombatEnergy(description)).toBe(false);
        });
    });
});
