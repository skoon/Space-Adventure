// The player's crit and evasion chance (0..1), used by the combat controller and shown on the character sheet.
const CRIT_BASE = { Rogue: 0.25 };
const CRIT_BASE_DEFAULT = 0.15;
const EVASION_CAP = 0.35;
const SYNAPTIC_EVASION = 0.05;

/**
 * @param {object} character
 * @param {(stat: string) => number} bonus the total passive bonus for a stat
 */
export function getCritChance(character, bonus) {
    return (CRIT_BASE[character.role] || CRIT_BASE_DEFAULT) + bonus('critChance');
}

/**
 * @param {object} character
 * @param {(stat: string) => number} bonus the total passive bonus for a stat
 */
export function getEvasion(character, bonus) {
    const implant = character.cybernetics?.nervous === 'synaptic_accelerator' ? SYNAPTIC_EVASION : 0;
    return Math.min(EVASION_CAP, bonus('dodgeChance') + implant);
}
