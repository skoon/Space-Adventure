/**
 * Galactic Odyssey - Main Game File
 * Coordinates all game systems and manages game state
 */

// Import all system modules
import { initCombatController, buildContext, startEncounter, startAmbush, startDerelictFight, startRandomEncounter, performAction, setTarget, endTurn, chooseOption, resumeFromSave } from './systems/combat-controller.js';
import { initCombatUI, renderCombat } from './systems/ui/combat-ui.js';
import { getStatusIcon } from './systems/ui/status-icons.js';
import { initQuests, acceptQuest, getJobBoardQuests, checkQuestProgress, applyQuestItem, applyQuestFlagWrites, applyReputation, resolveEncounterStep, getPendingEncounter, offerEncounter, getEffectiveAttribute } from './systems/quests.js';
import { initEquipment, getEffectiveStats, getGearStats, equipItem, unequipItem } from './systems/equipment.js';
import { initCharacter, createCharacter, gainXp, getCharacterAvatar, useHealItem, restartGame } from './systems/character.js';
import { initExploration, simulateExploration, travelDeeper } from './systems/exploration.js';
import { initEvents, generateRandomEvent, handleEvent } from './systems/events.js';
import { initSaveLoad, saveGame, loadGame, exportGame, importGame, autoSave, initializeSaveSystem } from './systems/saveload.js';
import { initUI, showScreen, addLog, updateMissionLog, updateUI, showLevelUpNotification, hideLevelUpNotification, showVictoryMessage, showSaveMessage, toggleQuestLog, switchQuestTab, startGame, showDialog, hideDialog, showTravelScreen, showSettingsModal, showStatsAllocationUI, closeStatsAllocationUI, allocateStat, showAchievementsUI, closeAchievementsUI, switchShipTab, switchOperationsTab, switchMobileTab, updateQuickCrewPanel, showDerelictScreen, showDialogue, hideDialogue, showDialogueRoll, showEpilogueCrawl } from './systems/ui.js';
import { initLocations, travelTo, getLocationDetails, getUnlockedLocations } from './systems/locations.js';
import { setScene, clearScene, preloadScenes } from './systems/ui/viewscreen.js';
import { initShop, buyItem, sellItem, getItemPrice, getItemSellPrice, orderItem, claimAllOrders } from './systems/shop.js';
import { initMarket } from './systems/market.js';
import { initCrafting, craftItem, discoverRecipe, getKnownRecipes, canCraft } from './systems/crafting.js';
import { initSettings, getDifficulty, setDifficulty, getShowImages, setShowImages, getLocale, setLocale, getVolume, setVolume, getMuted, setMuted } from './systems/settings.js';
import { initShip, upgradeModule, getScannerLevel, getMedbayHealAmount } from './systems/ship.js';
import { initDerelict, startDerelictRun, exploreRoom, escapeShip, failRun, turnLeft, turnRight, uTurn } from './systems/derelict.js';
import { initSkills, hasSkill, getPassiveBonus } from './systems/skills.js';
import { initUpgrades } from './systems/upgrades.js';
import { initAchievements, checkAchievement, updateDailyProgress } from './systems/achievements.js';
import { initCompanions, companionInterject, getActiveCompanion, getCompanionAbilityValue, resetCompanionTalkFlags, addTrust } from './systems/companions.js';
import { initCybernetics, getActiveSynergies, getSystemInstability } from './systems/cybernetics.js';
import { initAudio } from './systems/audio.js';
import { eventEmitter } from './systems/eventEmitter.js';
import { initCodex, unlockEnemyEntry } from './systems/codex.js';
import { initCodexUI, showCodexUI, closeCodexUI } from './systems/ui/codex-ui.js';
import { initCutscene, playCutscene, advanceBeat, skipCutscene } from './systems/cutscene.js';
import { initCutsceneUI, renderCutscene, hideCutscene } from './systems/ui/cutscene-ui.js';
import { rollRarity } from './systems/rarity.js';
import { tToken, localize } from './systems/theme-engine.js';
import { handleInstallImplant, handleUninstallImplant, handleInstallModChip, handleUninstallModChip, handleBuySpecializationPoint } from './systems/ui/cybernetics-ui.js';

import { locations } from './data/locations.js';
import { enemies, bosses } from './data/enemies.js';
import { quests } from './data/quests.js';
import { recipes } from './data/recipes.js';
import { items } from './data/items.js';
import { ENCOUNTERS, RANDOM_GROUPS } from './data/encounters.js';

// ============================================
// GAME DATA
// ============================================

// Locations Data
// Locations Data (Moved to data/locations.js)

// Enemies data
// Enemies data (Moved to data/enemies.js)

// Quests data
// Quests data (Moved to data/quests.js)

// Crafting Recipes
// Crafting Recipes (Moved to data/recipes.js)

// Items data (Equipment)
// Items data (Equipment)
// Items data (Equipment) (Moved to data/items.js)

// ============================================
// ERROR HANDLING
// ============================================

window.onerror = function(message, source, lineno, colno, error) {
    console.error("Global Error:", message, "at", source, ":", lineno, ":", colno);
    // Try to log to UI if possible
    try {
        const errDiv = document.getElementById("errorDisplay");
        if (errDiv) {
            errDiv.style.display = "block";
            errDiv.textContent = `Error: ${message}`;
            setTimeout(() => { errDiv.style.display = "none"; }, 5000);
        }
    } catch (e) {
        // Ignore errors in error handler
    }
    return false; // Let default handler run
};

// ============================================
// DOM ELEMENTS
// ============================================

const screens = {
  start: document.getElementById("startScreen"),
  creation: document.getElementById("characterCreationScreen"),
  exploring: document.getElementById("exploringScreen"),
  combat: document.getElementById("combatScreen"),
  defeat: document.getElementById("defeatScreen"),
  derelict: document.getElementById("derelictScreen")
};

const elements = {
  characterName: document.getElementById("characterName"),
  characterLevel: document.getElementById("characterLevel"),
  characterHp: document.getElementById("playerHp"),
  characterMaxHp: document.getElementById("playerMaxHp"),
  characterAtk: document.getElementById("characterAtk"),
  characterDef: document.getElementById("characterDef"),
  characterXp: document.getElementById("playerXp"),
  characterXpToNext: document.getElementById("xpToNext"),
  characterAvatar: document.getElementById("playerAvatar"),
  characterRaceRole: document.getElementById("characterRaceRole"),
  characterCredits: document.getElementById("characterCredits") // New UI element
};

const inventoryElement = document.getElementById("inventory");
const missionLogElement = document.getElementById("missionLog");

// Year in footer
document.getElementById("currentYear").textContent = new Date().getFullYear();

// ============================================
// INITIALIZE GAME
// ============================================

// Initialize game when DOM is loaded
document.addEventListener('DOMContentLoaded', initializeGame);

function initializeGame() {
  console.log("initializeGame called");
  // Game State Variables
  let gameState = "start";
  let character = null;
  let inventory = [];
  let playerStatusEffects = [];
  let log = [];
  let currentLocation = "terra_prime";
  let worldFlags = {};
  let combat = null;

  // Create state object with getters/setters
  const state = {
    get gameState() { return gameState; },
    set gameState(val) { gameState = val; },
    get character() { return character; },
    set character(val) { character = val; },
    get inventory() { return inventory; },
    set inventory(val) { inventory = val; },
    get playerStatusEffects() { return playerStatusEffects; },
    set playerStatusEffects(val) { playerStatusEffects = val; },
    get log() { return log; },
    set log(val) { log = val; },
    get currentLocation() { return currentLocation; },
    set currentLocation(val) { currentLocation = val; },
    get worldFlags() { return worldFlags; },
    set worldFlags(val) { worldFlags = val; },
    get combat() { return combat; },
    set combat(val) { combat = val; }
  };

  // Initialize all modules
  const deps = {
    state,
    data: { enemies, bosses, quests, items, locations, recipes },
    dom: { screens, elements, inventoryElement, missionLogElement },
    locations: { getUnlockedLocations, travelTo },
    settings: { getDifficulty, setDifficulty, getShowImages, setShowImages, getLocale, setLocale, getVolume, setVolume, getMuted, setMuted }
  };

  // Initialize UI first (needed by other modules)
  initUI({
    ...deps,
    equipment: { getEffectiveStats: () => ({ attack: 0, defense: 0, critChance: 0, evasion: 0 }), equipItem }, // Placeholder stats, real function
    character: { getCharacterAvatar: () => "👤", useHealItem }, // Placeholder avatar, real function
    shop: { getItemPrice, getItemSellPrice, buyItem, sellItem, orderItem }
  });

  // Initialize Equipment
  initEquipment({
    ...deps,
    ui: { addLog, updateUI }
  });

  // Initialize Character
  initCharacter({
    ...deps,
    ui: { addLog, updateUI, showScreen, showLevelUpNotification: wrappedShowLevelUpNotification, hideLevelUpNotification },
    exploration: { simulateExploration: () => { } } // Placeholder
  });

  // Initialize Quests
  initQuests({
    ...deps,
    ui: { addLog, updateUI, showVictoryMessage, showSaveMessage, showDialog, showDialogue, hideDialogue, showDialogueRoll, showEpilogueCrawl },
    companions: { companionInterject },
    combat: { startEncounter },
    theme: { tToken },
    character: { gainXp }
  });

  // Initialize Combat (tactical engine controller and its screen)
  initCombatController({
    ...deps,
    ui: {
      addLog, showScreen, setScene, showDialogue, hideDialogue, updateUI, showVictoryMessage,
      showDialog: showSituationCard,
      showDialogueRoll: showRollInSituationCard,
      renderCombat: (fight) => renderCombat(fight, buildContext())
    },
    encounters: { ENCOUNTERS, RANDOM_GROUPS },
    rng: () => Math.random(),
    companions: { getActiveCompanion, getCompanionAbilityValue, resetCompanionTalkFlags, addTrust },
    equipment: { getGearStats },
    skills: { hasSkill, getPassiveBonus },
    cybernetics: { getActiveSynergies, getSystemInstability },
    character: { getEffectiveAttribute, gainXp },
    ship: { getScannerLevel, getMedbayHealAmount },
    theme: { tToken },
    quests: { applyQuestFlagWrites, applyReputation, checkQuestProgress, resolveEncounterStep },
    rarity: { rollRarity },
    achievements: { checkAchievement, updateDailyProgress },
    codex: { unlockEnemyEntry },
    cutscene: { playCutscene },
    eventEmitter,
    derelict: { failRun }
  });
  initCombatUI({
    root: document.getElementById("combatRoot"),
    getStatusIcon,
    tToken,
    localize,
    onAction: (id) => performAction({ id }), // the screen hands over an action id; the engine takes { id }
    onTarget: setTarget,
    onEndTurn: endTurn,
    onChoice: chooseOption
  });

  // Initialize Events
  initEvents({
    ...deps,
    ui: { addLog, updateUI, showDialog, showTravelScreen },
    combat: { startRandomEncounter },
    character: { gainXp },
    quests: { checkQuestProgress, getJobBoardQuests, acceptQuest }
  });

  // Initialize Locations
  initLocations({
    ...deps,
    ui: { addLog, updateUI, setScene, preloadScenes },
    combat: { startAmbush }
  });

  // Initialize Shop
  initShop({
    ...deps,
    ui: { addLog, updateUI }
  });

  // Initialize Market
  initMarket({
    ...deps,
    ui: { addLog, updateUI }
  });

  // Initialize Exploration
  initExploration({
    ...deps,
    ui: { addLog, updateUI },
    events: { generateRandomEvent, handleEvent },
    quests: { getPendingEncounter, offerEncounter }
  });

  // Re-initialize Character with real simulateExploration
  initCharacter({
    ...deps,
    ui: { addLog, updateUI, showScreen, showLevelUpNotification: wrappedShowLevelUpNotification, hideLevelUpNotification },
    exploration: { simulateExploration }
  });

  // Initialize Save/Load
  initSaveLoad({
    ...deps,
    ui: { addLog, showSaveMessage, showScreen, updateUI },
    combat: { resumeFromSave }
  });

  // Re-initialize UI with all dependencies
  initUI({
    ...deps,
    equipment: { getEffectiveStats, equipItem, unequipItem },
    character: { getCharacterAvatar, useHealItem },
    quests: { applyQuestItem },
    shop: { getItemPrice, getItemSellPrice, buyItem, sellItem, orderItem }
  });

  // Initialize Crafting
  initCrafting({
    ...deps,
    ui: { addLog, updateUI }
  });

  // Initialize Ship
  initShip({
    ...deps,
    ui: { addLog, updateUI, showDialog },
    character: { gainXp }
  });

  // Initialize Derelict
  initDerelict({
    ...deps,
    ui: { addLog, updateUI, showScreen, showDerelictScreen, setScene, clearScene },
    character: { gainXp },
    quests: { checkQuestProgress },
    combat: { startDerelictFight }
  });

  // Initialize Skills
  initSkills({
    ...deps,
    ui: { addLog, updateUI }
  });

  // Initialize Upgrades
  initUpgrades({
    ...deps,
    ui: { addLog, updateUI }
  });

  // Initialize Achievements
  initAchievements({
    ...deps,
    ui: { addLog, updateUI, showDialog }
  });

  // Initialize Companions
  initCompanions({
    ...deps,
    ui: { addLog, updateUI }
  });

  // Initialize Cybernetics
  initCybernetics({
    ...deps,
    ui: { addLog, updateUI }
  });

  // Initialize Settings
  initSettings();

  // Initialize Audio
  const audio = initAudio();
  audio.setVolume(getVolume());
  audio.mute(getMuted());

  // Initialize Codex & Cutscenes
  initCodex({
    ...deps,
    ui: { addLog }
  });
  initCodexUI({ state });
  initCutsceneUI({ advanceBeat, skipCutscene });
  initCutscene({
    state,
    ui: { renderCutscene, hideCutscene }
  });
}

// ============================================
// COMBAT SITUATION CARD
// ============================================

// A random encounter's Sneak / Talk roll plays inside its situation card. showDialog closes the overlay as soon as
// an option's action returns, which would hide a roll that has just started, so the card is drawn with
// showDialogue and stays open while a roll runs; showDialogueRoll closes it when the roll ends.
let situationRollStarted = false;
let situationOptionRunning = false;

function showSituationCard(title, text, options, about) {
  showDialogue(title, text, options.map(option => ({
    ...option,
    action: () => {
      situationRollStarted = false;
      situationOptionRunning = true;
      try {
        option.action();
      } finally {
        situationOptionRunning = false;
      }
      if (!situationRollStarted) hideDialogue();
    }
  })), about);
}

// A roll from inside a fight is already in the combat log as text. Animating it would close whatever dialog opens next.
function showRollInSituationCard(roll) {
  if (!situationOptionRunning) {
    if (roll.onComplete) roll.onComplete();
    return;
  }
  situationRollStarted = true;
  showDialogueRoll(roll);
}

// ============================================
// AUTO-SAVE HOOKS
// ============================================

// Auto-save after level up
const originalShowLevelUpNotification = showLevelUpNotification;
const wrappedShowLevelUpNotification = function (level, statIncreases) {
  originalShowLevelUpNotification(level, statIncreases);
  setTimeout(autoSave, 500);
};

// Auto-save when character is created
const originalCreateCharacter = createCharacter;
const wrappedCreateCharacter = function (event) {
  originalCreateCharacter(event);
  setTimeout(autoSave, 500);
};

// Initialize save system on page load
window.addEventListener("DOMContentLoaded", initializeSaveSystem);

// ============================================
// EXPOSE FUNCTIONS TO WINDOW FOR HTML ONCLICK HANDLERS
// ============================================

window.startGame = startGame;
window.createCharacter = wrappedCreateCharacter;
window.travelDeeper = travelDeeper;
window.useHealItem = useHealItem;
window.restartGame = restartGame;
window.saveGame = saveGame;
window.loadGame = loadGame;
window.exportGame = exportGame;
window.importGame = importGame;
window.toggleQuestLog = toggleQuestLog;
window.acceptQuest = acceptQuest;
window.applyQuestItem = applyQuestItem;
window.unequipItem = unequipItem;
window.switchQuestTab = switchQuestTab;


window.hideLevelUpNotification = hideLevelUpNotification;
window.setDifficulty = setDifficulty;
window.getDifficulty = getDifficulty;
window.showSettingsModal = showSettingsModal;
window.upgradeModule = upgradeModule;

// Derelict functions
window.exploreRoom = exploreRoom;
window.escapeShip = escapeShip;
window.turnLeft = turnLeft;
window.turnRight = turnRight;
window.uTurn = uTurn;

// Stat allocation functions
window.showStatsAllocationUI = showStatsAllocationUI;
window.closeStatsAllocationUI = closeStatsAllocationUI;
window.allocateStat = allocateStat;
window.showAchievementsUI = showAchievementsUI;
window.closeAchievementsUI = closeAchievementsUI;
window.showCodexUI = showCodexUI;
window.closeCodexUI = closeCodexUI;

// Companion functions
window.switchShipTab = switchShipTab;
window.switchOperationsTab = switchOperationsTab;
window.switchMobileTab = switchMobileTab;
window.updateQuickCrewPanel = updateQuickCrewPanel;

// Cybernetics functions
window.installCyberneticImplant = handleInstallImplant;
window.uninstallCyberneticImplant = handleUninstallImplant;
window.installModChip = handleInstallModChip;
window.uninstallModChip = handleUninstallModChip;
window.purchaseSpecializationPoint = handleBuySpecializationPoint;
