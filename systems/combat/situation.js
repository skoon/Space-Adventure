import { buildWave } from './encounter.js';
import { rollCheck } from './roll.js';

export { rollCheck };

const SNEAK_BASE_DC = 10;
const TALK_DC = 12;
const BRIBABLE = ['corsairs', 'syndicate'];
const WAVE_STANDING = 30;
const HOSTILE_STANDING = -30;
const PAY_PER_LEVEL = 20;

export const payCost = (level) => PAY_PER_LEVEL * level;

export function getSituationOptions(group, { standing, credits, level, hazardLevel }) {
    const faction = group.faction;
    const rep = faction ? standing[faction] : 0;
    const options = [
        { id: 'fight', label: 'Fight', enabled: true },
        { id: 'sneak', label: 'Sneak past', roll: { attribute: 'agility', dc: SNEAK_BASE_DC + hazardLevel }, enabled: true }
    ];
    if (faction && rep > HOSTILE_STANDING) {
        options.push({ id: 'talk', label: 'Talk them down', roll: { attribute: 'charisma', dc: TALK_DC }, enabled: true });
        if (BRIBABLE.includes(faction)) {
            const cost = payCost(level);
            options.push({ id: 'pay', label: `Pay ${cost} credits`, cost, enabled: credits >= cost });
        }
    }
    if (faction && rep >= WAVE_STANDING) options.push({ id: 'wave', label: 'Wave them through', enabled: true });
    return options;
}

export function resolveSituation(optionId, group, context, rng) {
    const options = getSituationOptions(group, {
        standing: context.standing, credits: context.credits, level: context.level, hazardLevel: context.hazardLevel
    });
    const option = options.find(o => o.id === optionId);
    if (!option) throw new Error(`Situation option not offered: ${optionId}`);
    if (!option.enabled) throw new Error(`Situation option unavailable: ${optionId}`);
    if (optionId === 'fight') return { result: 'fight' };
    if (optionId === 'wave') return { result: 'avoided' };
    if (optionId === 'pay') return { result: 'avoided', cost: option.cost };
    const roll = rollCheck(option.roll, context, rng);
    return { result: roll.success ? 'avoided' : 'ambushed', roll };
}

export function avoidXp(group, context, rng) {
    const total = buildWave(group.enemies, context, rng).reduce((sum, e) => sum + e.rewardXp, 0);
    return Math.floor(total * 0.5);
}
