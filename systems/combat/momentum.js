export const MAX_MOMENTUM = 5;

export const MOMENTUM_GAINS = {
    hit: 1, interrupt: 2, kill: 2, assist: 1, readDefense: 1,
    vanguardBlock: 1, berserkerCrit: 1, siphon: 1, fleetingShadow: 1
};

export const ONCE_PER_ROUND = ['assist', 'readDefense', 'siphon'];

export function maxMomentum(context, stance) {
    const bonus = context.passives.maxMomentumBonus || 0;
    const overclock = stance === 'Support Overclock' ? 1 : 0;
    return MAX_MOMENTUM + bonus - overclock;
}

export function startingMomentum(context) {
    return context.passives.startMomentum || 0;
}

export function gainMomentum(player, source, context) {
    if (!Object.prototype.hasOwnProperty.call(MOMENTUM_GAINS, source)) {
        throw new Error(`Unknown momentum source: ${source}`);
    }
    const flags = player.roundFlags || {};
    if (ONCE_PER_ROUND.includes(source) && flags[source]) {
        return { player: { ...player, roundFlags: { ...flags } }, gained: 0 };
    }
    const room = Math.max(0, maxMomentum(context, player.stance) - player.momentum);
    const gained = Math.min(MOMENTUM_GAINS[source], room);
    const roundFlags = ONCE_PER_ROUND.includes(source) ? { ...flags, [source]: true } : { ...flags };
    return { player: { ...player, momentum: player.momentum + gained, roundFlags }, gained };
}

export function momentumCost(actionDef, context) {
    const cost = actionDef.momentum;
    if (cost > 0 && context.cybernetics.overcharge) return Math.max(1, cost - 1);
    return cost;
}
