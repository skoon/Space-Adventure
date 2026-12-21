const DOT_TYPES = ['burn', 'burning', 'poison'];
const STUNNED_INTENT = { kind: 'stunned', label: 'Stunned' };

export function hasStatus(unit, type) {
    return unit.statuses.some(s => s.type === type);
}

export function addStatus(unit, status) {
    if (hasStatus(unit, status.type)) return { ...unit, statuses: [...unit.statuses] };
    return { ...unit, statuses: [...unit.statuses, { ...status }] };
}

export function removeStatus(unit, type) {
    return { ...unit, statuses: unit.statuses.filter(s => s.type !== type) };
}

function eventUid(unit) {
    return unit.uid === undefined ? {} : { uid: unit.uid };
}

function applyPeriodicEffects(unit) {
    let hp = unit.hp;
    const events = [];
    for (const s of unit.statuses) {
        if (DOT_TYPES.includes(s.type)) {
            const amount = Math.min(s.damage, hp);
            hp -= amount;
            events.push({ type: 'status', ...eventUid(unit), status: s.type, kind: 'damage', amount });
        } else if (s.type === 'regen') {
            const amount = Math.min(s.heal, unit.maxHp - hp);
            hp += amount;
            events.push({ type: 'status', ...eventUid(unit), status: s.type, kind: 'heal', amount });
        }
    }
    return { hp, events };
}

export function tickUnit(unit) {
    const { hp, events } = applyPeriodicEffects(unit);
    const statuses = [];
    let result = { ...unit, hp };
    for (const s of unit.statuses) {
        const duration = s.duration - 1;
        if (duration > 0) {
            statuses.push({ ...s, duration });
            continue;
        }
        events.push({ type: 'status', ...eventUid(unit), status: s.type, kind: 'expired' });
        if (s.type === 'broken') {
            result.breakCurrent = unit.breakMax;
            events.push({ type: 'break', ...eventUid(unit), recovered: true });
        }
    }
    result.statuses = statuses;
    return { unit: result, events };
}

export function dealStagger(enemy, amount, staggerMultiplier) {
    if (hasStatus(enemy, 'broken')) return { enemy: { ...enemy, statuses: [...enemy.statuses] }, broke: false, interrupted: false };
    const scaled = Math.floor(amount * (1 + staggerMultiplier));
    const breakCurrent = Math.max(0, enemy.breakCurrent - scaled);
    if (breakCurrent > 0) return { enemy: { ...enemy, breakCurrent, statuses: [...enemy.statuses] }, broke: false, interrupted: false };

    const interrupted = Boolean(enemy.charge);
    let broken = { ...enemy, breakCurrent, charge: null, intent: { ...STUNNED_INTENT } };
    broken = addStatus(broken, { type: 'broken', duration: 2 });
    broken = addStatus(broken, { type: 'stunned', duration: 1 });
    return { enemy: broken, broke: true, interrupted };
}

export function applyStun(enemy) {
    const interrupted = Boolean(enemy.charge);
    const stunned = addStatus({ ...enemy, charge: null, intent: { ...STUNNED_INTENT } }, { type: 'stunned', duration: 1 });
    return { enemy: stunned, interrupted };
}

export function applyDelay(enemy) {
    return addStatus(enemy, { type: 'delayed', duration: 1 });
}
