export class HUD {
    static update(character) {
        if (!character) return;
        
        const healthFill = document.getElementById('hud-health-fill');
        const healthText = document.getElementById('hud-health-text');
        const maxHp = character.maxHp || 100;
        const hp = character.hp !== undefined ? character.hp : 0;
        if (healthFill) {
            const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
            healthFill.style.width = `${pct}%`;
        }
        if (healthText) {
            healthText.textContent = `${hp} / ${maxHp}`;
        }

        const energyFill = document.getElementById('hud-energy-fill');
        const energyText = document.getElementById('hud-energy-text');
        const maxEnergy = character.maxEnergy || 100;
        const energy = character.energy !== undefined ? character.energy : maxEnergy;
        if (energyFill) {
            const pct = Math.max(0, Math.min(100, (energy / maxEnergy) * 100));
            energyFill.style.width = `${pct}%`;
        }
        if (energyText) {
            energyText.textContent = `${energy} / ${maxEnergy}`;
        }

        const xpFill = document.getElementById('hud-xp-fill');
        const xpText = document.getElementById('hud-xp-text');
        const xpToNext = character.xpToNext || (character.level ? character.level * 100 : 100);
        const xp = character.xp || 0;
        if (xpFill) {
            const pct = Math.max(0, Math.min(100, (xp / xpToNext) * 100));
            xpFill.style.width = `${pct}%`;
        }
        if (xpText) {
            xpText.textContent = `${xp} / ${xpToNext}`;
        }

        const alertsBox = document.getElementById('hud-alerts');
        if (alertsBox) {
            if (character.alerts && character.alerts.length > 0) {
                alertsBox.textContent = character.alerts.join(' | ');
                alertsBox.classList.add('active');
            } else {
                alertsBox.textContent = '';
                alertsBox.classList.remove('active');
            }
        }
    }
}

/**
 * UI System Module
 * Handles UI updates, notifications, logs, and quest UI
 * Aggregates sub-modules
 */

// Import Sub-modules
import { initLogger, addLog, updateMissionLog } from './ui/logger.js';
import { initQuestUI, toggleQuestLog, switchQuestTab, renderQuestList, showJobBoard, hideJobBoard } from './ui/quest-ui.js';
import { initTravelUI, showTravelScreen, travelToLocation } from './ui/travel-ui.js';
import { initDistrictsUI, showDistricts } from './ui/districts-ui.js';
import { initShopUI, showShop, switchShopTab, updateShopUI } from './ui/shop-ui.js';
import { initInventoryUI, updateInventory, createInventoryItemButton } from './ui/inventory-ui.js';
import { initCraftingUI, showCraftingUI, updateCraftingUI } from './ui/crafting-ui.js';
import { initSettingsUI, showSettingsModal } from './ui/settings-ui.js';
import { 
    showLevelUpNotification, hideLevelUpNotification, 
    showVictoryMessage, showSaveMessage, 
    showDialog, hideDialog 
} from './ui/notifications.js';
import { showSaveLoadUI } from './ui/saveload-ui.js';

import { initAttributesUI, showStatsAllocationUI, closeStatsAllocationUI, allocateStat, updateAttributesBtnGlow } from './ui/attributes-ui.js';
import { initDialogueUI, showDialogue, hideDialogue, showDialogueRoll, showEpilogueCrawl } from './ui/dialogue-ui.js';
import { initViewscreen, setScene, clearScene, resetViewscreen, repaintViewscreen, preloadScenes, getThumbPath, paintThumb } from './ui/viewscreen.js';
import { initUpgrades } from './upgrades.js';
import { checkAchievement } from './achievements.js';
import { initAchievementsUI, showAchievementsUI, closeAchievementsUI } from './ui/achievements-ui.js';
import { showCodexUI, closeCodexUI } from './ui/codex-ui.js';
import { initCompanionsUI } from './ui/companions-ui.js';
import { initCyberneticsUI } from './ui/cybernetics-ui.js';
import { getActiveCompanion } from './companions.js';
import { renderDungeon } from './ui/dungeon-renderer.js';
import { SKILL_TREES, hasSkill, unlockSkill, SPECIALIZATION_TREES, hasSpecialization, unlockSpecialization } from './skills.js';
import { applyThemeToDOM, t } from './theme-engine.js';
import { initMobileUI, switchMobileTab } from './ui/mobile-ui.js';

// Re-export for external use
export { 
    addLog, updateMissionLog,
    toggleQuestLog, switchQuestTab, renderQuestList,
    showTravelScreen, travelToLocation,
    showShop, switchShopTab, updateShopUI,
    updateInventory, createInventoryItemButton,
    showCraftingUI, updateCraftingUI,
    showSettingsModal,
    showLevelUpNotification, hideLevelUpNotification, 
    showVictoryMessage, showSaveMessage, 
    showDialog, hideDialog,
    showStatsAllocationUI, closeStatsAllocationUI, allocateStat,
    showAchievementsUI, closeAchievementsUI,
    showCodexUI, closeCodexUI,
    showJobBoard,
    showDialogue, hideDialogue, showDialogueRoll, showEpilogueCrawl,
    showDistricts,
    switchMobileTab
};

import { items } from '../data/items.js';

// State object reference
let state;
let deps; // Store dependencies globally for the module
let currentOperationsTab = 'cargo';

// Render Cache
const renderCache = {
    character: {
        name: null,
        level: null,
        race: null,
        role: null,
        avatar: null
    },
    stats: {
        hp: null,
        maxHp: null,
        xp: null,
        xpToNext: null,
        credits: null,
        attack: null,
        defense: null,
        critChance: null,
        evasion: null,
        maxAp: null
    },
    equipment: {
        weapon: null,
        armor: null,
        accessory: null
    },
    orders: 0
};

/**
 * Initialize the UI module with required dependencies
 */
export function initUI(dependencies) {
    // Store state object reference
    deps = dependencies;
    deps.ui = { showDialog, addLog, updateUI, setScene, clearScene, resetViewscreen, repaintViewscreen, preloadScenes, getThumbPath, paintThumb };
    console.log("initUI called", deps);
    state = deps.state;

    // Reset render cache
    renderCache.character = { name: null, level: null, race: null, role: null, avatar: null };
    renderCache.stats = { hp: null, maxHp: null, xp: null, xpToNext: null, credits: null, attack: null, defense: null, critChance: null, evasion: null, maxAp: null };
    renderCache.equipment = { weapon: null, armor: null, accessory: null };
    renderCache.orders = 0;
    currentOperationsTab = 'cargo';

    // Initialize Sub-modules
    initLogger(deps, { log: { length: 0, lastEntry: null } });
    initQuestUI(deps);
    initTravelUI(deps, updateUI);
    initShopUI(deps, updateUI);
    initInventoryUI(deps, { inventory: null }, updateUI);
    initCraftingUI(deps);
    initSettingsUI(deps, showDialog);
    initAttributesUI(deps, updateUI);
    initAchievementsUI(deps);
    initCompanionsUI(deps, { updateUI, showDialog });
    initCyberneticsUI(deps);
    initDialogueUI(deps);
    initDistrictsUI(deps);
    initViewscreen(deps);
    initMobileUI();

    // Initialize Difficulty Selector (Start Screen)
    const difficultySelect = document.getElementById("difficultySelect");
    const difficultyDesc = document.getElementById("difficultyDesc");
    
    if (difficultySelect && deps.settings) {
        const currentDiff = deps.settings.getDifficulty();
        difficultySelect.value = currentDiff.id;
        if (difficultyDesc) difficultyDesc.textContent = currentDiff.description;
        
        difficultySelect.addEventListener("change", (e) => {
            const level = e.target.value;
            deps.settings.setDifficulty(level);
            
            const newDiff = deps.settings.getDifficulty();
            if (difficultyDesc) difficultyDesc.textContent = newDiff.description;
        });
    }

    // Apply initial theme
    updateTheme();
    applyThemeToDOM();
}

/**
 * Update the game theme based on current location
 */
function updateTheme() {
    document.body.classList.remove('theme-terra', 'theme-desert', 'theme-space');
    const theme = state.currentLocation && deps.data.locations[state.currentLocation]?.theme;
    if (theme) {
        document.body.classList.add(theme);
    } else {
        document.body.classList.add('theme-terra');
    }
}

/**
 * Show screen based on game state
 */
export function showScreen(screenName) {
    Object.values(deps.dom.screens).forEach(screen => {
        if (screen) screen.classList.remove("active-screen");
    });
    if (deps.dom.screens[screenName]) {
        deps.dom.screens[screenName].classList.add("active-screen");
    }
    if (screenName === 'exploring') {
        switchOperationsTab('cargo');
        syncAmbientScene();
    }
    if (screenName !== 'combat') {
        clearScene('enemy');
        clearScene('boss');
    } else {
        // A fight can start from an offer accepted on the Job Board: nothing stays open over the combat screen.
        hideJobBoard();
    }

    const exitBtn = document.getElementById("exitHeaderBtn");
    if (exitBtn) {
        if (screenName !== 'start' && screenName !== 'characterCreation' && state && state.character) {
            exitBtn.style.display = "block";
        } else {
            exitBtn.style.display = "none";
        }
    }
}

/**
 * Keep the viewscreen's ambient (lowest priority) scene pointed at the planet
 * the player is standing on. Idempotent — re-setting the same scene repaints
 * nothing.
 */
function syncAmbientScene() {
    const location = state && state.currentLocation && deps.data.locations[state.currentLocation];
    if (!location) return;
    setScene({
        kind: 'location',
        id: location.id,
        label: location.name,
        sub: `HAZARD LVL ${location.hazardLevel || 1}`,
        emoji: '🪐'
    });
}

/**
 * Get status effect icon
 */
export function getStatusEffectIcon(type) {
    const icons = {
        blocking: "🛡️",
        dodging: "💨",
        defenseBoost: "🔰",
        attackBoost: "⚔️",
        poison: "☠️",
        burn: "🔥",
        burning: "🔥",
        frozen: "❄️",
        electrified: "⚡",
        melted: "🧪",
        broken: "💥",
        stunned: "✨",
        defenseBreak: "⚠️"
    };
    return icons[type] || "✨";
}

/**
 * Update UI with current character stats
 * Optimized to only update changed elements
 */
export function updateUI() {
    if (!state.character) return;

    checkAchievement("level");
    checkAchievement("credits");

    updateTheme();
    updateCharacterInfo();
    updateStats();
    updateBars();
    if (state && state.character) {
        HUD.update(state.character);
    }
    
    // Sub-module updates
    updateInventory();
    updateShopUI();
    updatePendingOrders();
    updateMissionLog();
    updateEquipment();
    updateLocationDisplay();
    updateAttributesBtnGlow();
    
    const craftingModal = document.getElementById('craftingModal');
    if (craftingModal) {
        updateCraftingUI();
    }

    const crewPanel = document.getElementById('shipCrewPanel');
    if (crewPanel && !crewPanel.classList.contains('hidden') && crewPanel.style.display !== 'none') {
        import('./ui/companions-ui.js').then(m => m.renderCompanionsTab());
    }
    
    const cyberPanel = document.getElementById('shipCyberneticsPanel');
    if (cyberPanel && !cyberPanel.classList.contains('hidden') && cyberPanel.style.display !== 'none') {
        import('./ui/cybernetics-ui.js').then(m => m.renderCyberneticsTab());
    }
    
    // Update active operations tab if needed
    if (currentOperationsTab === 'crew') {
        updateQuickCrewPanel();
    }

    // Update Derelict UI if active
    if (state.gameState === "derelict" && state.derelict) {
        updateDerelictUI();
    }

    // Update districts modal if open
    const districtsModal = document.getElementById('districtsModal');
    if (districtsModal && !districtsModal.classList.contains('hidden') && districtsModal.style.display !== 'none') {
        import('./ui/districts-ui.js').then(m => m.renderDistricts());
    }

    // Apply the active theme terminology to the DOM
    applyThemeToDOM();
}

function updateDerelictUI() {
    const oxText = document.getElementById('derelictOxygenText');
    const oxBar = document.getElementById('derelictOxygenBar');
    const roomsText = document.getElementById('derelictRoomsText');
    const lootList = document.getElementById('derelictLootList');
    const mapContainer = document.getElementById('derelictMapContainer');

    if (oxText && state.derelict) {
        oxText.textContent = `${state.derelict.oxygen}/${state.derelict.maxOxygen}`;
        const pct = (state.derelict.oxygen / state.derelict.maxOxygen) * 100;
        oxBar.style.width = `${pct}%`;
        
        if (pct <= 25) {
            oxBar.classList.replace('bg-cyan-500', 'bg-red-500');
            oxText.classList.replace('text-cyan-400', 'text-red-500');
            oxText.classList.add('animate-pulse');
        } else {
            oxBar.classList.replace('bg-red-500', 'bg-cyan-500');
            oxText.classList.replace('text-red-500', 'text-cyan-400');
            oxText.classList.remove('animate-pulse');
        }
        
        roomsText.textContent = state.derelict.roomsExplored;
        
        // Render 3D viewport and minimap
        renderDungeon();
        
        // Update Action Buttons
        const exploreBtn = document.getElementById('derelictExploreBtn');
        if (exploreBtn) {
            const isAtAirlock = state.derelict.map[state.derelict.y][state.derelict.x] === 5;
            if (state.derelict.bossDefeated && isAtAirlock) {
                exploreBtn.disabled = true;
                exploreBtn.textContent = "Clear!";
                exploreBtn.className = "py-3 px-4 bg-gray-800 border border-gray-700 text-gray-500 rounded font-bold transition-colors cursor-not-allowed uppercase tracking-wider mt-auto";
            } else {
                exploreBtn.disabled = false;
                exploreBtn.textContent = "Move Forward (-1 O₂)";
                exploreBtn.className = "py-3 px-4 bg-cyan-900 hover:bg-cyan-800 text-white rounded font-bold transition-colors shadow-[0_0_10px_rgba(6,182,212,0.3)] border border-cyan-600 uppercase tracking-wider mt-auto";
            }
        }
        
        // Render Loot
        if (lootList) {
            lootList.innerHTML = '';
            if (state.derelict.currentLoot.length === 0) {
                lootList.innerHTML = '<span class="text-gray-500 italic">No cargo secured yet.</span>';
            } else {
                state.derelict.currentLoot.forEach(item => {
                    const span = document.createElement('span');
                    span.className = 'bg-gray-800 text-gray-300 px-2 py-1 rounded border border-gray-600';
                    span.textContent = item;
                    lootList.appendChild(span);
                });
            }
        }
    }
}

function updateLocationDisplay() {
    const display = document.getElementById("currentLocationDisplay");
    if (display && state.currentLocation && deps.data.locations[state.currentLocation]) {
        display.textContent = t(deps.data.locations[state.currentLocation].name);
    }
}

function updateCharacterInfo() {
    const char = state.character;
    const elements = deps.dom.elements;
    
    if (renderCache.character.name !== char.name) {
        if (elements.characterName) elements.characterName.textContent = char.name;
        renderCache.character.name = char.name;
    }
    
    if (renderCache.character.level !== char.level) {
        if (elements.characterLevel) elements.characterLevel.textContent = char.level;
        renderCache.character.level = char.level;
    }
    
    const getCharacterAvatar = deps.character.getCharacterAvatar;
    const avatar = getCharacterAvatar(char.race, char.role);
    if (renderCache.character.avatar !== avatar) {
        if (elements.characterAvatar) elements.characterAvatar.textContent = avatar;
        renderCache.character.avatar = avatar;
    }
    
    const raceRole = `${t(char.race)} ${t(char.role)}`;
    if (renderCache.character.raceRole !== raceRole) {
        if (elements.characterRaceRole) elements.characterRaceRole.textContent = raceRole;
        renderCache.character.raceRole = raceRole;
    }
    
    // Update SP & Attribute Points
    const spEl = document.getElementById("characterSkillPoints");
    if (spEl) {
        const skillPts = char.skillPoints || 0;
        const statPts = char.statPoints || 0;
        let text = `SP: ${skillPts}`;
        if (statPts > 0) {
            text += ` | Attribute Points: ${statPts}`;
        }
        spEl.textContent = text;
    }
}

function updateStats() {
    const char = state.character;
    const elements = deps.dom.elements;
    const stats = deps.equipment.getEffectiveStats();
    
    // HP
    if (renderCache.stats.hp !== char.hp) {
        if (elements.characterHp) elements.characterHp.textContent = char.hp;
        renderCache.stats.hp = char.hp;
    }
    if (renderCache.stats.maxHp !== char.maxHp) {
        if (elements.characterMaxHp) elements.characterMaxHp.textContent = char.maxHp;
        renderCache.stats.maxHp = char.maxHp;
    }

    // Energy
    if (elements.characterEnergy && renderCache.stats.energy !== char.energy) {
        elements.characterEnergy.textContent = char.energy;
        renderCache.stats.energy = char.energy;
    }
    if (elements.characterMaxEnergy && renderCache.stats.maxEnergy !== char.maxEnergy) {
        elements.characterMaxEnergy.textContent = char.maxEnergy;
        renderCache.stats.maxEnergy = char.maxEnergy;
    }
    
    // XP
    if (renderCache.stats.xp !== char.xp) {
        if (elements.characterXp) elements.characterXp.textContent = char.xp;
        renderCache.stats.xp = char.xp;
    }
    
    const xpToNext = char.level * 100;
    if (renderCache.stats.xpToNext !== xpToNext) {
        if (elements.characterXpToNext) elements.characterXpToNext.textContent = xpToNext;
        renderCache.stats.xpToNext = xpToNext;
    }
    
    // Credits
    if (renderCache.stats.credits !== char.credits) {
        if (elements.characterCredits) elements.characterCredits.textContent = char.credits || 0;
        renderCache.stats.credits = char.credits;
    }
    
    // Effective Stats
    if (renderCache.stats.attack !== stats.attack) {
        if (elements.characterAtk) elements.characterAtk.textContent = stats.attack;
        renderCache.stats.attack = stats.attack;
    }
    if (renderCache.stats.defense !== stats.defense) {
        if (elements.characterDef) elements.characterDef.textContent = stats.defense;
        renderCache.stats.defense = stats.defense;
    }

    updateChance("critChance", "characterCrit", stats.critChance);
    updateChance("evasion", "characterEvasion", stats.evasion);

    // AP refills every round of a fight, so only the amount per round means anything here.
    const maxAp = char.maxAp || 3;
    if (renderCache.stats.maxAp !== maxAp) {
        const apEl = document.getElementById("characterMaxAp");
        if (apEl) apEl.textContent = maxAp;
        renderCache.stats.maxAp = maxAp;
    }
}

function updateChance(stat, elementId, chance) {
    if (renderCache.stats[stat] === chance) return;
    const el = document.getElementById(elementId);
    if (el) el.textContent = `${Math.round(chance * 100)}%`;
    renderCache.stats[stat] = chance;
}

function updateBars() {
    const char = state.character;
    const xpToNext = char.level * 100;
    
    const xpPercentage = (char.xp / xpToNext) * 100;
    const xpBar = document.getElementById("xpBar");
    if (xpBar) xpBar.style.width = `${xpPercentage}%`;

    const hpPercentage = (char.hp / char.maxHp) * 100;
    const hpBar = document.getElementById("hpBar");
    if (hpBar) hpBar.style.width = `${hpPercentage}%`;
}

function styleEquipmentSlot(elementId, itemName) {
    const el = document.getElementById(elementId);
    if (!el) return;
    
    if (!itemName) {
        el.textContent = "Empty";
        el.className = "text-gray-500 font-bold";
        return;
    }
    
    el.textContent = itemName;
    const item = items[itemName];
    if (item && item.rarity) {
        if (item.rarity === "Rare") {
            el.className = "text-blue-400 font-bold";
        } else if (item.rarity === "Epic") {
            el.className = "text-purple-400 font-bold";
        } else if (item.rarity === "Legendary") {
            el.className = "text-yellow-500 font-bold";
        } else {
            el.className = "text-gray-200 font-bold";
        }
    } else {
        el.className = "text-gray-200 font-bold";
    }
}

function updateEquipment() {
    if (!state.character || !state.character.equipment) return;
    
    const equip = state.character.equipment;
    
    if (renderCache.equipment.weapon !== equip.weapon) {
        styleEquipmentSlot("equipWeapon", equip.weapon);
        renderCache.equipment.weapon = equip.weapon;
    }
    
    if (renderCache.equipment.armor !== equip.armor) {
        styleEquipmentSlot("equipArmor", equip.armor);
        renderCache.equipment.armor = equip.armor;
    }
    
    if (renderCache.equipment.accessory !== equip.accessory) {
        styleEquipmentSlot("equipAccessory", equip.accessory);
        renderCache.equipment.accessory = equip.accessory;
    }
}

function updatePendingOrders() {
    if (!state.character) return; // Guard clause
    const pendingCount = state.character.pendingOrders?.length || 0;
    if (renderCache.orders !== pendingCount) {
        const pendingOrdersEl = document.getElementById("characterPendingOrders");
        if (pendingOrdersEl) {
            pendingOrdersEl.textContent = pendingCount;
        }
        renderCache.orders = pendingCount;
    }
}

/**
 * Start the game by opening the start new game slot selector
 */
export function startGame() {
    if (!state) {
        console.error("State is undefined in startGame!");
        return;
    }
    showSaveLoadUI('newgame');
}

/**
 * Show the Skills Modal
 */
export function showSkillsUI() {
    const modal = document.getElementById('skillsModal');
    if (modal) {
        switchSkillsTab('class');
        modal.classList.remove('hidden');
    }
}

/**
 * Switch Skills tab (Class Skills vs. Neural Specializations)
 */
export function switchSkillsTab(tab) {
    window.switchSkillsTab = switchSkillsTab; // bind to window context
    
    const btnClass = document.getElementById('btnSkillsTabClass');
    const btnSpec = document.getElementById('btnSkillsTabSpec');
    
    if (tab === 'class') {
        if (btnClass) {
            btnClass.className = "px-4 py-1.5 bg-cyan-900/50 text-cyan-400 border border-cyan-800 rounded font-mono text-xs uppercase tracking-wider transition-all";
        }
        if (btnSpec) {
            btnSpec.className = "px-4 py-1.5 bg-gray-900 text-gray-400 border border-gray-800 rounded font-mono text-xs uppercase tracking-wider transition-all";
        }
        renderSkillTree();
    } else {
        if (btnClass) {
            btnClass.className = "px-4 py-1.5 bg-gray-900 text-gray-400 border border-gray-800 rounded font-mono text-xs uppercase tracking-wider transition-all";
        }
        if (btnSpec) {
            btnSpec.className = "px-4 py-1.5 bg-cyan-900/50 text-cyan-400 border border-cyan-800 rounded font-mono text-xs uppercase tracking-wider transition-all";
        }
        renderSpecializationTree();
    }
}

/**
 * Render the Specialization Tree
 */
export function renderSpecializationTree() {
    if (!state.character) return;
    
    const container = document.getElementById('skillTreeContainer');
    const spDisplay = document.getElementById('skillsSpDisplay');
    const roleDesc = document.getElementById('skillsRoleDesc');
    
    if (!container) return;
    
    spDisplay.textContent = state.character.specializationPoints || 0;
    if (roleDesc) roleDesc.textContent = "Neural Specializations & Subroutines (Generic Enhancements)";
    
    container.innerHTML = '';
    container.className = "grid grid-cols-1 md:grid-cols-3 gap-4 max-h-[60vh] overflow-y-auto pr-2 custom-scrollbar-cyan";
    
    Object.entries(SPECIALIZATION_TREES).forEach(([pathName, pathSkills]) => {
        const column = document.createElement('div');
        column.className = "flex flex-col gap-4 bg-gray-900/40 p-4 border border-cyan-900/30 rounded-lg shadow-inner";
        
        const pathHeader = document.createElement('h4');
        pathHeader.className = "text-xs font-bold text-cyan-400 border-b border-cyan-900/50 pb-2 mb-2 uppercase tracking-widest font-mono text-center";
        pathHeader.textContent = `🧬 ${pathName} 🧬`;
        column.appendChild(pathHeader);
        
        pathSkills.forEach(skill => {
            const isUnlocked = hasSpecialization(skill.id);
            const canUnlock = !isUnlocked && (!skill.requires || hasSpecialization(skill.requires));
            const lackSp = (state.character.specializationPoints || 0) < skill.cost;
            
            let statusClass = "border-gray-800 bg-gray-950 opacity-40";
            if (isUnlocked) statusClass = "border-green-500 bg-green-950/20 shadow-[0_0_8px_rgba(34,197,94,0.15)]";
            else if (canUnlock && !lackSp) statusClass = "border-cyan-500 bg-cyan-950/20 cursor-pointer hover:bg-cyan-900/20 shadow-[0_0_8px_rgba(6,182,212,0.15)]";
            else if (canUnlock && lackSp) statusClass = "border-yellow-600 bg-yellow-950/10";
            
            const node = document.createElement('div');
            node.className = `p-3 border rounded transition-all flex items-start gap-3 ${statusClass}`;
            
            let costText = isUnlocked ? 'UNLOCKED' : `Cost: ${skill.cost} SP`;
            
            node.innerHTML = `
                <div class="text-3xl">${skill.icon}</div>
                <div class="flex-grow font-mono text-xs">
                    <div class="flex justify-between items-center mb-1">
                        <h3 class="text-sm font-bold ${isUnlocked ? 'text-green-400' : 'text-cyan-300'}">${skill.name}</h3>
                        <span class="text-[9px] font-bold ${isUnlocked ? 'text-green-400' : 'text-yellow-500'} font-mono">${costText}</span>
                    </div>
                    <p class="text-[10px] text-gray-400 mt-1 leading-normal">${skill.description}</p>
                    ${skill.requires && !hasSpecialization(skill.requires) 
                        ? `<p class="text-[9px] text-red-400 mt-1 font-mono">Requires: ${pathSkills.find(s => s.id === skill.requires)?.name || skill.requires}</p>` 
                        : ''}
                </div>
            `;
            
            if (canUnlock && !lackSp) {
                node.onclick = () => {
                    const res = unlockSpecialization(skill.id);
                    if (res.success) {
                        renderSpecializationTree();
                        updateUI();
                    } else {
                        addLog(res.message);
                    }
                };
            }
            
            column.appendChild(node);
        });
        
        container.appendChild(column);
    });
}

/**
 * Close the Skills Modal
 */
export function closeSkillsUI() {
    const modal = document.getElementById('skillsModal');
    if (modal) {
        modal.classList.add('hidden');
    }
}

/**
 * Render the Skill Tree
 */
export function renderSkillTree() {
    if (!state.character) return;
    
    const role = state.character.role;
    const tree = SKILL_TREES[role];
    
    const container = document.getElementById('skillTreeContainer');
    const spDisplay = document.getElementById('skillsSpDisplay');
    const roleDesc = document.getElementById('skillsRoleDesc');
    
    if (!container || !tree) return;
    
    spDisplay.textContent = state.character.skillPoints || 0;
    if (roleDesc) roleDesc.textContent = `${role} Talents & Subroutines`;
    
    container.innerHTML = '';
    // Use grid columns for side-by-side path layout
    container.className = "grid grid-cols-1 md:grid-cols-2 gap-6 max-h-[60vh] overflow-y-auto pr-2 custom-scrollbar-cyan";
    
    // Group skills by path (specialization)
    const paths = {};
    tree.forEach(skill => {
        const pathName = skill.path || 'General';
        if (!paths[pathName]) paths[pathName] = [];
        paths[pathName].push(skill);
    });
    
    Object.entries(paths).forEach(([pathName, pathSkills]) => {
        const column = document.createElement('div');
        column.className = "flex flex-col gap-4 bg-gray-900/40 p-4 border border-cyan-900/30 rounded-lg shadow-inner";
        
        const pathHeader = document.createElement('h4');
        pathHeader.className = "text-sm font-bold text-cyan-400 border-b border-cyan-900/50 pb-2 mb-2 uppercase tracking-widest font-mono text-center";
        pathHeader.textContent = `⚡ ${pathName} Branch ⚡`;
        column.appendChild(pathHeader);
        
        pathSkills.forEach(skill => {
            const isUnlocked = hasSkill(skill.id);
            const canUnlock = !isUnlocked && (!skill.requires || hasSkill(skill.requires));
            const lackSp = state.character.skillPoints < skill.cost;
            
            let statusClass = "border-gray-800 bg-gray-950 opacity-40";
            if (isUnlocked) statusClass = "border-green-500 bg-green-950/20 shadow-[0_0_8px_rgba(34,197,94,0.15)]";
            else if (canUnlock && !lackSp) statusClass = "border-cyan-500 bg-cyan-950/20 cursor-pointer hover:bg-cyan-900/20 shadow-[0_0_8px_rgba(6,182,212,0.15)]";
            else if (canUnlock && lackSp) statusClass = "border-yellow-600 bg-yellow-950/10";
            
            const node = document.createElement('div');
            node.className = `p-3 border rounded transition-all flex items-start gap-3 ${statusClass}`;
            
            node.innerHTML = `
                <div class="text-3xl">${skill.icon}</div>
                <div class="flex-grow">
                    <div class="flex justify-between items-center">
                        <h3 class="text-sm font-bold ${isUnlocked ? 'text-green-400' : 'text-cyan-300'}">${skill.name}</h3>
                        <span class="text-[10px] font-bold ${isUnlocked ? 'text-green-400' : 'text-yellow-500'} font-mono">${isUnlocked ? 'UNLOCKED' : `Cost: ${skill.cost} SP`}</span>
                    </div>
                    <p class="text-xs text-gray-400 mt-1">${skill.description}</p>
                    ${skill.requires && !hasSkill(skill.requires) ? `<p class="text-[9px] text-red-400 mt-1 font-mono">Requires: ${tree.find(s => s.id === skill.requires)?.name || skill.requires}</p>` : ''}
                </div>
            `;
            
            if (canUnlock && !lackSp) {
                node.onclick = () => {
                    const res = unlockSkill(skill.id);
                    if (res.success) {
                        renderSkillTree();
                        updateUI();
                    } else {
                        addLog(res.message);
                    }
                };
            }
            
            column.appendChild(node);
        });
        
        container.appendChild(column);
    });
}

/**
 * Show Ship Hub UI
 */
export function showShipUI() {
    const modal = document.getElementById('shipHubModal');
    if (modal) {
        modal.classList.remove('hidden');
        modal.style.display = 'flex';
        if (window.switchShipTab) {
            window.switchShipTab('systems');
        } else {
            renderShipModules();
        }
    }
}

/**
 * Close Ship Hub UI
 */
export function closeShipUI() {
    const modal = document.getElementById('shipHubModal');
    if (modal) {
        modal.classList.add('hidden');
        modal.style.display = 'none';
    }
}

/**
 * Render Ship Modules
 */
export async function renderShipModules() {
    if (!state.character || !state.character.ship) return;
    
    const shipModule = await import('./ship.js');
    const modules = shipModule.shipModules;
    const getUpgradeCost = shipModule.getUpgradeCost;
    const canAffordUpgrade = shipModule.canAffordUpgrade;
    
    const container = document.getElementById('shipModulesContainer');
    if (!container) return;
    
    container.innerHTML = '';
    
    // Render Ship Shields Health Status Card if shield level > 0
    const shieldLevel = state.character.ship.shieldLevel || 0;
    if (shieldLevel > 0) {
        const shields = state.character.ship.shields || 0;
        const maxShields = state.character.ship.maxShields || (shieldLevel * 50);
        
        const shieldStatusNode = document.createElement('div');
        shieldStatusNode.className = `p-4 border border-cyan-500 rounded bg-cyan-950/20 mb-4`;
        
        // Recharge options
        const scrapCount = state.inventory.filter(i => i === 'Scrap Metal').length;
        const canAffordScrapRecharge = shields < maxShields && scrapCount >= 1;
        
        const creditsCost = Math.ceil((maxShields - shields) * 2);
        const canAffordCreditsRecharge = shields < maxShields && state.character.credits >= creditsCost && creditsCost > 0;
        
        shieldStatusNode.innerHTML = `
            <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h3 class="font-bold text-cyan-400 text-lg flex items-center gap-2">🛡️ ${t("Deflector Shields")}</h3>
                    <p class="text-xs text-gray-300 mt-1">${t("Shield Integrity")}: <span class="font-mono text-cyan-400 font-bold">${shields}/${maxShields}</span></p>
                    <div class="w-48 bg-gray-800 rounded-full h-2 mt-2">
                        <div class="bg-cyan-500 h-2 rounded-full transition-all" style="width: ${(shields / maxShields) * 100}%"></div>
                    </div>
                </div>
                <div class="flex flex-col sm:flex-row gap-2">
                    <button id="rechargeScrapBtn" class="px-3 py-1.5 text-xs font-bold rounded ${canAffordScrapRecharge ? 'bg-cyan-600 hover:bg-cyan-500 text-white' : 'bg-gray-700 text-gray-500 cursor-not-allowed'}" ${!canAffordScrapRecharge ? 'disabled' : ''}>
                        🔧 ${t("Recharge (-1 Scrap, +25 HP)")}
                    </button>
                    <button id="rechargeCreditsBtn" class="px-3 py-1.5 text-xs font-bold rounded ${canAffordCreditsRecharge ? 'bg-teal-600 hover:bg-teal-500 text-white' : 'bg-gray-700 text-gray-500 cursor-not-allowed'}" ${!canAffordCreditsRecharge ? 'disabled' : ''}>
                        💳 ${t("Repair Hull")} (-${creditsCost} ${t("CR")})
                    </button>
                </div>
            </div>
        `;
        
        if (canAffordScrapRecharge) {
            shieldStatusNode.querySelector('#rechargeScrapBtn').onclick = () => {
                const idx = state.inventory.indexOf('Scrap Metal');
                if (idx > -1) {
                    state.inventory.splice(idx, 1);
                    state.character.ship.shields = Math.min(maxShields, shields + 25);
                    addLog(`🔧 Used 1 Scrap Metal to recharge deflector shields by 25 points.`);
                    renderShipModules();
                    updateUI();
                }
            };
        }
        
        if (canAffordCreditsRecharge) {
            shieldStatusNode.querySelector('#rechargeCreditsBtn').onclick = () => {
                state.character.credits -= creditsCost;
                state.character.ship.shields = maxShields;
                addLog(`🔧 Paid ${creditsCost} Credits to fully recharge ship deflector shields.`);
                renderShipModules();
                updateUI();
            };
        }
        
        container.appendChild(shieldStatusNode);
    }
    
    Object.values(modules).forEach(mod => {
        const currentLevel = state.character.ship[mod.id + 'Level'] || 0;
        const isMaxLevel = currentLevel >= mod.maxLevel;
        const cost = getUpgradeCost(mod.id, currentLevel);
        const canAfford = cost ? canAffordUpgrade(cost) : false;
        
        let costHtml = '';
        if (!isMaxLevel && cost) {
            costHtml = `<div class="text-xs mt-2 text-yellow-400">${t("Upgrade Cost")}: ${cost.credits} ${t("Credits")}`;
            if (Object.keys(cost.materials).length > 0) {
                costHtml += `, ${Object.entries(cost.materials).map(([k, v]) => `${v}x ${t(k)}`).join(', ')}`;
            }
            costHtml += `</div>`;
        }
        
        const node = document.createElement('div');
        node.className = `p-4 border border-cyan-800 rounded bg-slate-900/50 mb-2`;
        
        let buttonHtml = '';
        if (isMaxLevel) {
            buttonHtml = `<button class="px-4 py-1 bg-gray-600 text-gray-300 rounded cursor-not-allowed text-xs font-bold" disabled>${t("MAX LEVEL")}</button>`;
        } else {
            const btnClass = canAfford 
                ? "bg-cyan-600 hover:bg-cyan-500 text-white" 
                : "bg-gray-600 text-gray-400 cursor-not-allowed";
            buttonHtml = `<button class="px-4 py-1 rounded text-xs font-bold transition-colors ${btnClass}" ${!canAfford ? 'disabled' : ''}>${t("UPGRADE")}</button>`;
        }
        
        node.innerHTML = `
            <div class="flex justify-between items-start">
                <div>
                    <h3 class="font-bold text-cyan-300 text-lg">${t(mod.name)} <span class="text-sm text-cyan-600">LVL ${currentLevel}</span></h3>
                    <p class="text-gray-400 mt-1">${t(mod.descriptions[currentLevel] || mod.descriptions[mod.descriptions.length - 1])}</p>
                    ${costHtml}
                </div>
                <div>
                    ${buttonHtml}
                </div>
            </div>
        `;
        
        if (!isMaxLevel && canAfford) {
            const btn = node.querySelector('button');
            btn.onclick = () => {
                if (shipModule.upgradeModule(mod.id)) {
                    renderShipModules();
                }
            };
        }
        
        container.appendChild(node);
    });

    // Render Planetary Travel Navigation Card
    const engineLevel = state.character.ship.engineLevel || 1;
    let reachText = "local system nodes (Terra Prime, Norkon Outpost)";
    if (engineLevel === 2) {
        reachText = "outer star systems (Xylo Delta)";
    } else if (engineLevel >= 3) {
        reachText = "deep space anomalies (Nebula Outpost)";
    }

    const navNode = document.createElement('div');
    navNode.className = `p-4 border border-cyan-800 rounded bg-slate-900/50 mb-2 mt-4`;
    navNode.innerHTML = `
        <div class="flex justify-between items-start flex-col sm:flex-row gap-4">
            <div>
                <h3 class="font-bold text-cyan-300 text-lg">🌌 Sector Navigation Map</h3>
                <p class="text-gray-400 mt-1">Initiate planetary transit. Current engines allow travel to ${reachText}.</p>
            </div>
            <div class="flex items-center sm:self-center">
                <button onclick="import('./systems/ui.js').then((m) => { m.closeShipUI(); m.showTravelScreen(); })" 
                        class="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-xs font-bold transition-colors shadow-[0_0_10px_rgba(6,182,212,0.4)] whitespace-nowrap">
                    LAUNCH MAP
                </button>
            </div>
        </div>
    `;
    container.appendChild(navNode);
}

/**
 * Play Travel Animation
 */
export function playTravelAnimation(callback) {
    const overlay = document.getElementById('travelAnimationOverlay');
    if (!overlay) {
        if (callback) callback();
        return;
    }
    
    overlay.classList.remove('hidden');
    overlay.style.display = 'flex';
    setScene({ kind: 'event', id: 'hyperspace', label: 'HYPERSPACE TRANSIT', emoji: '✨' });
    
    // Play for 2 seconds
    setTimeout(() => {
        overlay.classList.add('hidden');
        overlay.style.display = 'none';
        clearScene('event');
        if (callback) callback();
    }, 2000);
}

/**
 * Show Derelict Screen
 */
export function showDerelictScreen() {
    showScreen("derelict");
    updateDerelictUI();
}

/**
 * Switch between Ship Systems and Crew Quarter tabs inside Ship Hub Modal
 */
export function switchShipTab(tab) {
    const tabSystems = document.getElementById('tabShipSystems');
    const tabCrew = document.getElementById('tabCrewQuarter');
    const tabCybernetics = document.getElementById('tabCybernetics');
    const systemsPanel = document.getElementById('shipSystemsPanel');
    const crewPanel = document.getElementById('shipCrewPanel');
    const cyberneticsPanel = document.getElementById('shipCyberneticsPanel');
    
    if (!tabSystems || !tabCrew || !tabCybernetics || !systemsPanel || !crewPanel || !cyberneticsPanel) return;
    
    if (tab === 'systems') {
        tabSystems.className = "py-2 px-4 border-b-2 border-cyan-500 text-cyan-400 font-bold transition-all text-sm";
        tabCrew.className = "py-2 px-4 border-b-2 border-transparent text-gray-400 hover:text-gray-300 font-bold transition-all text-sm";
        tabCybernetics.className = "py-2 px-4 border-b-2 border-transparent text-gray-400 hover:text-gray-300 font-bold transition-all text-sm";
        systemsPanel.classList.remove('hidden');
        systemsPanel.style.display = 'block';
        crewPanel.classList.add('hidden');
        crewPanel.style.display = 'none';
        cyberneticsPanel.classList.add('hidden');
        cyberneticsPanel.style.display = 'none';
        renderShipModules();
    } else if (tab === 'crew') {
        tabCrew.className = "py-2 px-4 border-b-2 border-cyan-500 text-cyan-400 font-bold transition-all text-sm";
        tabSystems.className = "py-2 px-4 border-b-2 border-transparent text-gray-400 hover:text-gray-300 font-bold transition-all text-sm";
        tabCybernetics.className = "py-2 px-4 border-b-2 border-transparent text-gray-400 hover:text-gray-300 font-bold transition-all text-sm";
        crewPanel.classList.remove('hidden');
        crewPanel.style.display = 'block';
        systemsPanel.classList.add('hidden');
        systemsPanel.style.display = 'none';
        cyberneticsPanel.classList.add('hidden');
        cyberneticsPanel.style.display = 'none';
        import('./ui/companions-ui.js').then(m => m.renderCompanionsTab());
    } else if (tab === 'cybernetics') {
        tabCybernetics.className = "py-2 px-4 border-b-2 border-cyan-500 text-cyan-400 font-bold transition-all text-sm";
        tabSystems.className = "py-2 px-4 border-b-2 border-transparent text-gray-400 hover:text-gray-300 font-bold transition-all text-sm";
        tabCrew.className = "py-2 px-4 border-b-2 border-transparent text-gray-400 hover:text-gray-300 font-bold transition-all text-sm";
        cyberneticsPanel.classList.remove('hidden');
        cyberneticsPanel.style.display = 'block';
        systemsPanel.classList.add('hidden');
        systemsPanel.style.display = 'none';
        crewPanel.classList.add('hidden');
        crewPanel.style.display = 'none';
        import('./ui/cybernetics-ui.js').then(m => m.renderCyberneticsTab());
    }
}

/**
 * Switch between Cargo & Gear and Crew & Skills tabs in the exploring screen
 */
export function switchOperationsTab(tab) {
    currentOperationsTab = tab;
    const tabCargo = document.getElementById('tabCargoGear');
    const tabCrew = document.getElementById('tabCrewSkills');
    const panelCargo = document.getElementById('panelCargoGear');
    const panelCrew = document.getElementById('panelCrewSkills');
    
    if (tab === 'cargo') {
        if (tabCargo) {
            tabCargo.className = "py-1 px-3 border-b-2 border-cyan-500 text-cyan-400 font-bold transition-all";
        }
        if (tabCrew) {
            tabCrew.className = "py-1 px-3 border-b-2 border-transparent text-gray-400 hover:text-gray-300 font-bold transition-all";
        }
        if (panelCargo) {
            panelCargo.classList.remove('hidden');
            panelCargo.style.display = 'flex';
        }
        if (panelCrew) {
            panelCrew.classList.add('hidden');
            panelCrew.style.display = 'none';
        }
    } else if (tab === 'crew') {
        if (tabCargo) {
            tabCargo.className = "py-1 px-3 border-b-2 border-transparent text-gray-400 hover:text-gray-300 font-bold transition-all";
        }
        if (tabCrew) {
            tabCrew.className = "py-1 px-3 border-b-2 border-cyan-500 text-cyan-400 font-bold transition-all";
        }
        if (panelCargo) {
            panelCargo.classList.add('hidden');
            panelCargo.style.display = 'none';
        }
        if (panelCrew) {
            panelCrew.classList.remove('hidden');
            panelCrew.style.display = 'flex';
        }
        updateQuickCrewPanel();
    }
}

/**
 * Update quick status info for active crew and unlocked passive subroutines
 */
export function updateQuickCrewPanel() {
    if (!state || !state.character) return;
    
    // 1. Update companion UI
    const activeCompanion = getActiveCompanion();
    const avatarEl = document.getElementById('quickCompanionAvatar');
    const nameEl = document.getElementById('quickCompanionName');
    const levelEl = document.getElementById('quickCompanionLevel');
    const skillEl = document.getElementById('quickCompanionSkill');
    
    if (avatarEl && nameEl && levelEl && skillEl) {
        if (activeCompanion) {
            avatarEl.textContent = activeCompanion.avatar || "👤";
            nameEl.textContent = `${t(activeCompanion.name)} - ${t(activeCompanion.role)}`;
            levelEl.textContent = `${t("LVL")} ${activeCompanion.level} (${activeCompanion.trust} ${t("Trust")})`;
            skillEl.textContent = `${t("Ability")}: ${t(activeCompanion.abilityName)} - ${t(activeCompanion.abilityDesc)}`;
        } else {
            avatarEl.textContent = "👤";
            nameEl.textContent = t("No active crew deployed");
            levelEl.textContent = "";
            skillEl.textContent = t("Deploy a companion in the Ship Hub to receive assistance.");
        }
    }
    
    // 2. Update skills list
    const skillsListEl = document.getElementById('quickSkillsList');
    if (skillsListEl) {
        skillsListEl.innerHTML = '';
        const role = state.character.role;
        const tree = SKILL_TREES[role] || [];
        
        let hasAnySkill = false;
        tree.forEach(skill => {
            if (hasSkill(skill.id)) {
                hasAnySkill = true;
                const item = document.createElement('div');
                item.className = "bg-cyan-950/30 border border-cyan-900/50 p-2 rounded flex items-center gap-2";
                item.innerHTML = `
                    <span class="text-base">${skill.icon || '✨'}</span>
                    <div class="min-w-0 flex-grow">
                        <div class="font-bold text-cyan-400 truncate text-[11px]">${skill.name}</div>
                        <div class="text-[9px] text-gray-400 truncate" title="${skill.description}">${skill.description}</div>
                    </div>
                `;
                skillsListEl.appendChild(item);
            }
        });
        
        if (!hasAnySkill) {
            skillsListEl.innerHTML = `
                <div class="col-span-2 text-center text-gray-600 py-4 italic text-[11px]">
                    No passive subroutines unlocked yet.
                </div>
            `;
        }
    }
}
