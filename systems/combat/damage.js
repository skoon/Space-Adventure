const hasStatus = (enemy, ...types) => enemy.statuses.some(s => types.includes(s.type));

export function effectiveEnemyDefense(enemy) {
    const melted = hasStatus(enemy, 'melted') ? 5 : 0;
    const shreds = enemy.statuses
        .filter(s => s.type === 'defenseBreak')
        .map(s => {
            if (typeof s.value !== 'number') {
                throw new Error(`Enemy defenseBreak status has no numeric value: ${JSON.stringify(s)}`);
            }
            return s.value;
        });
    const shred = shreds.length > 0 ? Math.max(...shreds) : 0;
    return Math.max(0, enemy.defense - melted - shred);
}

export function playerHitDamage({
    attack, enemy, damageType, multiplier = 1,
    crit = { isCrit: false, multiplier: 2 }, passives = {}
}) {
    const consumed = [];
    const events = [];
    let dmg = Math.floor(Math.max(1, attack - effectiveEnemyDefense(enemy)) * multiplier);

    if (hasStatus(enemy, 'broken')) dmg *= 2;

    if (damageType === 'Physical' && hasStatus(enemy, 'frozen')) {
        dmg *= 2;
        consumed.push('frozen');
        events.push({ type: 'status', uid: enemy.uid, status: 'frozen', kind: 'shatter' });
    }

    const opportunist = passives.opportunistDmg || 0;
    if (opportunist > 0 && hasStatus(enemy, 'poison', 'stunned')) {
        dmg = Math.floor(dmg * (1 + opportunist));
    }

    const plasma = passives.plasmaDmgMultiplier || 0;
    if (damageType === 'Plasma' && plasma > 0) {
        dmg = Math.floor(dmg * (1 + plasma));
    }

    const resist = enemy.resistances && enemy.resistances[damageType];
    if (typeof resist === 'number') dmg = Math.floor(dmg * resist);

    if (hasStatus(enemy, 'guard')) dmg = Math.floor(dmg * 0.5);

    return { amount: crit.isCrit ? Math.floor(dmg * crit.multiplier) : dmg, consumed, events };
}

export function enemyHitDamage({ attack, multiplier = 1, defense, blocking = false, damageReduction = 0 }) {
    const raw = Math.floor(attack * multiplier);
    const minDamage = Math.max(1, Math.floor(raw * 0.15));
    let dmg = Math.max(minDamage, raw - defense);
    if (blocking) dmg = Math.max(1, Math.floor(dmg * 0.5));
    if (damageReduction > 0) dmg = Math.floor(dmg * (1 - damageReduction));
    return dmg;
}

export function itemHitDamage({ value, enemy, damageType }) {
    const resist = enemy.resistances && enemy.resistances[damageType];
    return typeof resist === 'number' ? Math.floor(value * resist) : value;
}

export function rollCrit({ chance, guaranteed = false, multiplierBonus = 0 }, rng) {
    const isCrit = guaranteed || rng() < chance;
    return { isCrit, multiplier: 2 + multiplierBonus };
}

export function weaponDamageType(items, weaponName) {
    if (!weaponName) return 'Physical';
    const item = items[weaponName];
    if (!item) throw new Error(`Unknown weapon: ${weaponName}`);
    return item.damageType || 'Physical';
}
