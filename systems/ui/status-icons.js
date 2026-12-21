import { STATUS_ICONS } from '../../data/status-icons.js';

/**
 * The icon the combat screen shows for a status type.
 * @param {string} type a status `type` from the combat engine
 * @returns {string}
 */
export function getStatusIcon(type) {
    if (!Object.prototype.hasOwnProperty.call(STATUS_ICONS, type)) throw new Error(`Unknown status type: ${type}`);
    return STATUS_ICONS[type];
}
