// The one attribute check used everywhere: d20 + floor(attribute / 2) against a DC.
export function rollCheck({ attribute, dc }, context, rng) {
    const value = context.attributes[attribute];
    if (typeof value !== 'number' || Number.isNaN(value)) throw new Error(`Unknown or non-numeric attribute: ${attribute}`);
    const modifier = Math.floor(value / 2);
    const d20 = Math.floor(rng() * 20) + 1;
    const total = d20 + modifier;
    return { attribute, dc, d20, total, success: total >= dc };
}

export const rollEvent = (roll) => ({ type: 'roll', ...roll });
