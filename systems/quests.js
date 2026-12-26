/**
 * Quest System Module
 * Handles quest management, progress tracking, and completion
 */

import { items } from '../data/items.js';
import { ENCOUNTERS } from '../data/encounters.js';
import { leadEnemyName } from './combat/encounter.js';
import { IMPLANTS, getModStatsBonus } from './cybernetics.js';
import { getSpecializationPassiveBonus } from './skills.js';

// State object reference
let state;

// Dependencies
let addLog, updateUI, showVictoryMessage, showSaveMessage, showDialog;
let quests;
let deps;

/**
 * Initialize the quest module with required dependencies
 */
export function initQuests(dependencies) {
    deps = dependencies;
    state = deps.state;

    // Data
    quests = deps.data.quests;

    // Functions
    addLog = deps.ui.addLog;
    updateUI = deps.ui.updateUI;
    showVictoryMessage = deps.ui.showVictoryMessage;
    showSaveMessage = deps.ui.showSaveMessage;
    showDialog = deps.ui.showDialog;
}

const FACTION_LEADERS = { federation: 'vance', corsairs: 'nesta', syndicate: 'thorne' };

let lastOfferedFight = null;

/**
 * A quest's id without its class: story_act3 for story_act3_warrior
 */
export function getBaseQuestId(questId) {
    return questId.replace(/_(warrior|rogue|scientist)$/, "");
}

/**
 * Who stands at an NPC's post. The faction that holds sway puts its leader in its rivals' places,
 * but an NPC the player still has a quest from stays until it is closed.
 */
export function getNpcAtPost(npcId) {
    const ruler = FACTION_LEADERS[state.worldFlags?.factionSway];
    if (!ruler || !Object.values(FACTION_LEADERS).includes(npcId)) return npcId;
    const hasOpenQuest = Object.keys(state.character?.activeQuests || {}).some(id => quests[id]?.giver?.id === npcId);
    return hasOpenQuest ? npcId : ruler;
}

/**
 * Map questId to class specific quest variant if it exists
 */
export function getRoleQuestId(questId) {
    if (!state || !state.character) return questId;
    const role = (state.character.role || "Warrior").toLowerCase();
    const roleQuestId = `${questId}_${role}`;
    if (quests && quests[roleQuestId]) {
        return roleQuestId;
    }
    return questId;
}

/**
 * Accept a quest
 * @returns {boolean} whether the quest was accepted
 */
export function acceptQuest(questId) {
    const mappedQuestId = getRoleQuestId(questId);
    if (!state.character || state.character.activeQuests[mappedQuestId] || state.character.completedQuests.includes(mappedQuestId)) return false;

    const quest = quests[mappedQuestId];
    if (!quest) return false;

    // Prerequisite checks for main story quests to prevent sequence breaking
    if (quest.isMainStory) {
        const baseId = getBaseQuestId(mappedQuestId);

        if (baseId === "quest_branch_01") {
            const hasStory01 = state.character.completedQuests.some(q => q.startsWith("story_01"));
            if (!hasStory01) {
                addLog(`[!] Cannot accept ${quest.title} yet: Must complete preceding main story quest.`);
                return false;
            }
        } else if (baseId === "story_act2_fed" || baseId === "story_act2_cor" || baseId === "story_act2_syn") {
            const hasBranch01 = state.character.completedQuests.some(q => q.startsWith("quest_branch_01"));
            if (!hasBranch01) {
                addLog(`[!] Cannot accept ${quest.title} yet: Must complete preceding main story quest.`);
                return false;
            }
        } else if (baseId === "story_act3") {
            const hasAct2 = state.character.completedQuests.some(q => 
                q.startsWith("story_act2_fed") || q.startsWith("story_act2_cor") || q.startsWith("story_act2_syn")
            );
            if (!hasAct2) {
                addLog(`[!] Cannot accept ${quest.title} yet: Must complete preceding main story quest.`);
                return false;
            }
        }
    }

    state.character.activeQuests[mappedQuestId] = { progress: 0, currentStep: 0 };
    if (quest.isDynamic) state.character.bounties = { ...state.character.bounties, [mappedQuestId]: quest };
    addLog(`[!] Quest Accepted: ${quest.title}`);
    showSaveMessage(`Quest Accepted: ${quest.title}`);

    advanceToVisibleStep(mappedQuestId);

    if (quest.steps && quest.steps.length > 0 && state.character.activeQuests[mappedQuestId].currentStep >= quest.steps.length) {
        completeQuest(mappedQuestId);
        return true;
    }

    // If the first step is a choice, trigger it immediately
    triggerChoiceStepIfActive(mappedQuestId);
    return true;
}

/**
 * Check quest progress for a specific action
 */
export function checkQuestProgress(type, target, amount) {
    if (!state.character) return;

    Object.keys(state.character.activeQuests).forEach(questId => {
        const quest = quests[questId];
        if (!quest) return;

        let targetType = quest.type;
        let targetTarget = quest.target;
        let targetAmount = quest.amount;

        // Handle multi-step quests
        const activeQuest = state.character.activeQuests[questId];
        if (quest.steps && quest.steps.length > 0) {
            const currentStepIndex = activeQuest.currentStep || 0;
            if (currentStepIndex < quest.steps.length) {
                const step = quest.steps[currentStepIndex];
                targetType = step.type;
                targetTarget = step.target;
                targetAmount = step.amount;
            } else {
                // Should be completed already
                return;
            }
        }

        // Choice and encounter steps do not progress via standard game events; dialogs and fight outcomes drive them
        if (targetType === "choice" || targetType === "encounter") return;

        if (targetType === type && targetTarget === target) {
            const currentProgress = activeQuest.progress;
            if (currentProgress < targetAmount) {
                state.character.activeQuests[questId].progress += amount;

                if (state.character.activeQuests[questId].progress >= targetAmount) {
                    completeObjective(questId);
                }
            }
        }
    });
}

function completeObjective(questId) {
    if (quests[questId].steps?.length > 0) completeStep(questId);
    else completeQuest(questId);
}

/**
 * How far along a quest's current collect objective is, counting what the player carries.
 * @returns {{ target: string, amount: number, have: number, canHandOver: boolean } | null} null when the quest isn't collecting
 */
export function getCollectStatus(questId) {
    const quest = quests[questId];
    const activeQuest = state.character?.activeQuests?.[questId];
    if (!quest || !activeQuest || activeQuest.readyToTurnIn) return null;

    const objective = quest.steps?.length > 0 ? quest.steps[activeQuest.currentStep || 0] : quest;
    if (objective?.type !== 'collect') return null;

    const { target, amount } = objective;
    const carried = state.inventory.filter(name => name === target).length;
    return { target, amount, have: Math.min(amount, Math.max(activeQuest.progress, carried)), canHandOver: carried >= amount };
}

/**
 * The active quest from this giver whose items the player is carrying in full, or null
 */
export function getHandOverQuest(giverId) {
    return Object.keys(state.character.activeQuests)
        .find(id => quests[id]?.giver?.id === giverId && getCollectStatus(id)?.canHandOver) ?? null;
}

/**
 * Give the quest the items it is collecting. They leave the inventory, so one pile can't pay for two quests.
 */
export function handOverQuestItems(questId) {
    const status = getCollectStatus(questId);
    if (!status?.canHandOver) throw new Error(`handOverQuestItems: not carrying what quest '${questId}' needs`);

    for (let i = 0; i < status.amount; i++) state.inventory.splice(state.inventory.indexOf(status.target), 1);
    state.character.activeQuests[questId].progress = status.amount;
    addLog(`Handed over ${status.amount} ${status.target} for quest: ${quests[questId].title}`);
    completeObjective(questId);
}

/**
 * Complete a quest step
 */
export function completeStep(questId) {
    if (!state.character || !state.character.activeQuests[questId]) return;

    const quest = quests[questId];
    const activeQuest = state.character.activeQuests[questId];
    const currentStepIndex = activeQuest.currentStep || 0;
    const step = quest.steps[currentStepIndex];

    // Grant Step Rewards
    if (step.rewards) {
        if (step.rewards.xp) {
            // Call gainXp if available in character deps, else do it manually
            const gainXpFn = deps?.character?.gainXp;
            if (gainXpFn) {
                gainXpFn(step.rewards.xp);
            } else {
                state.character.xp += step.rewards.xp;
            }
            addLog(`Step Reward: +${step.rewards.xp} XP`);
        }
        if (step.rewards.items) {
            step.rewards.items.forEach(item => {
                state.inventory.push(item);
                addLog(`Step Reward: +1 ${item}`);
            });
        }
    }

    // Show Dialog (only if not a choice step, choice steps handle dialog rendering themselves)
    if (step.dialog && showDialog && step.type !== 'choice') {
        showDialog(step.dialog.title, resolveDialogText(step.dialog), [], { speaker: step.dialog.speaker });
    }

    applyQuestFlagWrites(step);

    // Advance Step
    activeQuest.progress = 0;
    setCurrentStep(activeQuest, currentStepIndex + 1);
    advanceToVisibleStep(questId);

    addLog(`✅ Quest Step Completed!`);

    // Check if all steps are done
    if (activeQuest.currentStep >= quest.steps.length) {
        completeQuest(questId);
    } else {
        updateUI();
        // Trigger next step if it's a choice step
        triggerChoiceStepIfActive(questId);
    }
}

/**
 * Complete a quest and grant rewards
 */
export function completeQuest(questId) {
    const mappedQuestId = getRoleQuestId(questId);
    if (!state.character || !state.character.activeQuests[mappedQuestId]) return;

    const quest = quests[mappedQuestId];
    const activeQuest = state.character.activeQuests[mappedQuestId];

    // Prevent quests with givers (and main story/scavenger's gamble side quests) from auto-completing in space.
    // They must be turned in explicitly at their respective NPC.
    const requiresTurnIn = quest.isMainStory || quest.giver || questId === "quest_branch_02" || mappedQuestId.includes("quest_branch_02");
    if (requiresTurnIn && !activeQuest.turnedInByNpc) {
        activeQuest.readyToTurnIn = true;
        const giverInfo = quest.giver 
            ? `Return to ${quest.giver.name} in ${quest.giver.location}` 
            : "Return to the quest-giver NPC in their district";
        addLog(`[!] OBJECTIVES COMPLETE: ${giverInfo} to hand in '${quest.title}' and claim your rewards.`);
        updateUI();
        return;
    }

    // Grant Rewards
    if (quest.rewards) {
        if (quest.rewards.xp) {
            const gainXpFn = deps?.character?.gainXp;
            if (gainXpFn) {
                gainXpFn(quest.rewards.xp);
            } else {
                state.character.xp += quest.rewards.xp;
            }
            addLog(`Quest Reward: +${quest.rewards.xp} XP`);
        }

        if (quest.rewards.items) {
            quest.rewards.items.forEach(item => {
                state.inventory.push(item);
                addLog(`Quest Reward: +1 ${item}`);
            });
        }
    }

    // Award Faction Reputation
    let factionId = quest.requiredFaction?.faction;
    if (!factionId && quest.requiredPlanet && deps?.data?.locations?.[quest.requiredPlanet]) {
        factionId = deps.data.locations[quest.requiredPlanet].controllingFaction;
    }
    
    if (factionId && state.character.factions && state.character.factions[factionId] !== undefined) {
        state.character.factions[factionId] = Math.min(100, state.character.factions[factionId] + 15);
        addLog(`📈 Reputation: Completed work for the ${factionId.toUpperCase()}! (+15 Reputation, Standing: ${state.character.factions[factionId]})`);
    }

    // Update world flags on quest completion
    if (state.worldFlags) {
        if (questId.startsWith("story_act2_fed")) {
            state.worldFlags.factionSway = "federation";
        } else if (questId.startsWith("story_act2_cor")) {
            state.worldFlags.factionSway = "corsairs";
        } else if (questId.startsWith("story_act2_syn")) {
            state.worldFlags.factionSway = "syndicate";
        } else if (questId.startsWith("story_act3")) {
            state.worldFlags.gameCompleted = true;
        }
    }

    // Move to completed
    delete state.character.activeQuests[questId];
    state.character.completedQuests.push(questId);

    addLog(`✅ Quest Completed: ${quest.title}!`);
    showVictoryMessage(`Quest Completed: ${quest.title}`);

    updateUI();

    // Storyline successor quest auto-accept, once the quest it follows is done
    const nextQuestId = state.character.storyline?.nextQuestId;
    if (nextQuestId && leadsTo(quest, nextQuestId)) {
        delete state.character.storyline.nextQuestId;
        addLog(`[!] Continuing storyline...`);
        setTimeout(() => {
            acceptQuest(nextQuestId);
        }, 1000);
    }
}

function leadsTo(quest, nextQuestId) {
    const choices = (quest.steps || []).flatMap(step => step.choices || []);
    return choices.some(choice => Object.values(choice.successorQuests || {}).includes(nextQuestId));
}

/**
 * Get quest data by ID
 */
export function getQuest(questId) {
    return quests[questId];
}

/**
 * Helper to calculate effective narrative attribute including equipment and cybernetics
 */
export function getEffectiveAttribute(attributeName) {
    if (!state.character) return 0;
    
    let baseVal = state.character[attributeName] || 0;
    let gearBonus = 0;
    
    // Equipment Bonuses
    if (state.character.equipment) {
        const equip = state.character.equipment;
        ['weapon', 'armor', 'accessory'].forEach(slot => {
            const itemId = equip[slot];
            if (itemId) {
                const item = items[itemId];
                if (item) {
                    if (item.stats && item.stats[attributeName] !== undefined) {
                        gearBonus += item.stats[attributeName];
                    } else if (item[attributeName] !== undefined) {
                        gearBonus += item[attributeName];
                    }
                }
            }
        });
    }
    
    // Cybernetics Bonuses
    let cyberBonus = 0;
    if (state.character.cybernetics) {
        const cyb = state.character.cybernetics;
        ['head', 'arms', 'torso', 'nervous'].forEach(slot => {
            const implantId = cyb[slot];
            if (implantId && IMPLANTS && IMPLANTS[implantId]) {
                const implant = IMPLANTS[implantId];
                if (implant.stats && implant.stats[attributeName] !== undefined) {
                    cyberBonus += implant.stats[attributeName];
                } else if (implant[attributeName] !== undefined) {
                    cyberBonus += implant[attributeName];
                }
            }
        });
    }
    
    // Mod Chip Bonuses
    const modBonus = getModStatsBonus ? getModStatsBonus(attributeName) : 0;

    // Specialization Tree Bonuses
    const specBonus = getSpecializationPassiveBonus ? getSpecializationPassiveBonus(attributeName) : 0;
    
    return baseVal + gearBonus + cyberBonus + modBonus + specBonus;
}

/**
 * Read a story flag from storyline.variables (undefined if unset).
 */
export function getFlag(name) {
    return state?.character?.storyline?.variables?.[name];
}

/**
 * Compare two values with a named operator. Returns false + warns in the console on unknown op.
 */
function compareOp(a, op, b) {
    switch (op) {
        case '>=': return a >= b;
        case '>': return a > b;
        case '<=': return a <= b;
        case '<': return a < b;
        case '==': return a === b;
        case '!=': return a !== b;
        default:
            console.warn(`Story flag: unknown operator '${op}'`);
            return false;
    }
}

/**
 * Check if the player character meets choice requirements
 */
export function checkChoiceRequirements(requires) {
    if (!requires) return true;
    if (!state.character) return false;

    if (requires.role && state.character.role !== requires.role) {
        return false;
    }

    if (requires.race && state.character.race !== requires.race) {
        return false;
    }

    if (requires.stat) {
        const { name, value } = requires.stat;
        let playerVal = 0;

        if (name === "strength" || name === "agility" || name === "intelligence" || name === "charisma") {
            playerVal = getEffectiveAttribute(name);
        } else if (name === "attack" || name === "defense") {
            let baseVal = state.character[name] || 0;
            if (state.character.equipment) {
                const equip = state.character.equipment;
                const getWeaponAtk = () => {
                    if (!equip.weapon) return 0;
                    const item = items[equip.weapon];
                    if (!item) return 0;
                    return (item.stats && item.stats.attack) ? item.stats.attack : (item.attack || 0);
                };
                const getArmorDef = () => {
                    if (!equip.armor) return 0;
                    const item = items[equip.armor];
                    if (!item) return 0;
                    return (item.stats && item.stats.defense) ? item.stats.defense : (item.defense || 0);
                };
                const getAccessoryBonus = (stat) => {
                    if (!equip.accessory) return 0;
                    const item = items[equip.accessory];
                    if (!item) return 0;
                    return (item.stats && item.stats[stat]) ? item.stats[stat] : (item[stat] || 0);
                };

                if (name === "attack") {
                    playerVal = baseVal + getWeaponAtk() + getAccessoryBonus("attack");
                } else if (name === "defense") {
                    playerVal = baseVal + getArmorDef() + getAccessoryBonus("defense");
                }
            } else {
                playerVal = baseVal;
            }
        } else {
            playerVal = state.character[name] || 0;
        }

        if (playerVal < value) return false;
    }

    if (requires.faction && state.character.factions) {
        const { id, value } = requires.faction;
        const currentRep = state.character.factions[id] || 0;
        if (currentRep < value) return false;
    }

    if (requires.npc && state.character.npcs) {
        const { id, value } = requires.npc;
        const currentDisp = state.character.npcs[id]?.disposition || 0;
        if (currentDisp < value) return false;
    }

    if (requires.flag !== undefined) {
        if (typeof requires.flag === 'string') {
            if (!getFlag(requires.flag)) return false;
        } else {
            const { name, op, value } = requires.flag;
            const current = getFlag(name);
            if (op !== undefined) {
                if (!compareOp(current, op, value)) return false;
            } else if (value !== undefined) {
                if (current !== value) return false;
            } else if (!current) {
                return false;
            }
        }
    }

    if (requires.memoryFlag !== undefined) {
        const npcs = state.character.npcs || {};
        const found = Object.values(npcs).some(
            npc => Array.isArray(npc.memoryFlags) && npc.memoryFlags.includes(requires.memoryFlag)
        );
        if (!found) return false;
    }

    return true;
}

/**
 * The only place currentStep changes. encounterDone belongs to one step, so it resets with it.
 */
function setCurrentStep(activeQuest, index) {
    activeQuest.currentStep = index;
    delete activeQuest.encounterDone;
}

/**
 * Skip currentStep forward past any step whose showIf fails.
 */
export function advanceToVisibleStep(questId) {
    const quest = quests[questId];
    const activeQuest = state.character?.activeQuests?.[questId];
    if (!quest || !quest.steps || !activeQuest) return;
    while (activeQuest.currentStep < quest.steps.length) {
        const step = quest.steps[activeQuest.currentStep];
        if (step.showIf && !checkChoiceRequirements(step.showIf)) {
            setCurrentStep(activeQuest, activeQuest.currentStep + 1);
        } else {
            break;
        }
    }
}

/**
 * Return the first variant's text whose showIf passes, else fallback.
 * @param {Array<{showIf?: object, text: string}>} variants
 * @param {string|null} fallback
 */
export function resolveVariantText(variants, fallback) {
    if (Array.isArray(variants)) {
        for (const v of variants) {
            if (checkChoiceRequirements(v.showIf)) return v.text;
        }
    }
    return fallback;
}

/**
 * Resolve a step dialog's text, honoring optional variants.
 */
export function resolveDialogText(dialog) {
    if (!dialog) return '';
    return resolveVariantText(dialog.variants, dialog.text);
}

/**
 * Add faction reputation deltas (clamped to -100..100) and log each change.
 */
export function applyReputation(reputation) {
    if (!reputation || !state.character.factions) return;
    for (const [factionId, amount] of Object.entries(reputation)) {
        state.character.factions[factionId] = (state.character.factions[factionId] || 0) + amount;
        state.character.factions[factionId] = Math.max(-100, Math.min(100, state.character.factions[factionId]));
        const sign = amount >= 0 ? '+' : '';
        addLog(`Reputation: ${factionId.toUpperCase()} ${sign}${amount}`);
    }
}

/**
 * Apply setFlags (literal) and incFlags (numeric add) from a choice or step.
 * Flags are internal, so nothing here reaches the player's log.
 */
export function applyQuestFlagWrites(source) {
    if (!source || !state?.character?.storyline?.variables) return;
    const vars = state.character.storyline.variables;

    if (source.setFlags) {
        for (const [key, value] of Object.entries(source.setFlags)) {
            vars[key] = value;
        }
    }
    if (source.incFlags) {
        for (const [key, delta] of Object.entries(source.incFlags)) {
            let current = vars[key];
            if (typeof current !== 'number') {
                if (current !== undefined) {
                    console.warn(`Story flag: incFlags on non-numeric '${key}', resetting to 0`);
                }
                current = 0;
            }
            vars[key] = current + delta;
        }
    }
}

/**
 * Record the faction the player sides with. It decides who offers Act II.
 */
function setAlignment(faction) {
    state.character.storyline.alignment = faction;
    if (state.worldFlags) state.worldFlags.allianceChoice = faction;
}

/**
 * The lead enemy of a scene that leaves only the fight, or null when the player can still choose.
 */
function getForcedFoe(step) {
    const encounterId = step.choices.length === 1 && step.choices[0].triggerCombat?.encounter;
    return encounterId ? leadEnemyName(ENCOUNTERS[encounterId]) : null;
}

/**
 * Display branching choices dialog
 */
function showBranchingChoiceDialog(questId, step) {
    if (!showDialog) return;

    const dialogOptions = step.choices.map((choice, idx) => {
        const passesCheck = checkChoiceRequirements(choice.requires);
        let text = choice.text;

        if (choice.requires) {
            const reqTexts = [];
            if (choice.requires.role) reqTexts.push(choice.requires.role);
            if (choice.requires.stat) {
                const { name, value } = choice.requires.stat;
                reqTexts.push(`${name.toUpperCase()} >= ${value}`);
            }
            if (choice.requires.faction) {
                const { id, value } = choice.requires.faction;
                reqTexts.push(`${id.toUpperCase()} REP >= ${value}`);
            }
            if (choice.requires.npc) {
                const { id, value } = choice.requires.npc;
                reqTexts.push(`${id.toUpperCase()} DISP >= ${value}`);
            }
            if (choice.requires.flag) {
                const f = choice.requires.flag;
                reqTexts.push(typeof f === 'string'
                    ? `FLAG: ${f}`
                    : `FLAG: ${f.name} ${f.op || '='} ${f.value ?? 'set'}`);
            }
            if (choice.requires.memoryFlag) {
                reqTexts.push(`MEM: ${choice.requires.memoryFlag}`);
            }
            text = `[${reqTexts.join(', ')}] ${text}`;
        }

        return {
            text: text,
            disabled: !passesCheck,
            action: () => {
                evaluateChoice(questId, idx);
            }
        };
    });

    // Without this, a choice the player meets no requirement for could not be closed.
    if (dialogOptions.length > 0 && dialogOptions.every(option => option.disabled)) {
        dialogOptions.push({ text: deps.theme.tToken('questChoiceLater'), action: () => addLog(deps.theme.tToken('questChoiceLocked')) });
    }

    const resolvedPrompt = resolveVariantText(step.dialogTextVariants, step.dialogText) || "Choose your path:";
    showDialog(step.dialogTitle || "Choice Required", resolvedPrompt, dialogOptions, { enemy: getForcedFoe(step), speaker: step.speaker });
}

/**
 * Trigger choice step if it's active in the quest line
 */
export function triggerChoiceStepIfActive(questId) {
    if (!state.character || !state.character.activeQuests[questId]) return;

    const quest = quests[questId];
    if (!quest || !quest.steps) return;
    const activeQuest = state.character.activeQuests[questId];
    const currentStepIndex = activeQuest.currentStep || 0;

    if (currentStepIndex >= quest.steps.length) return;

    const step = quest.steps[currentStepIndex];
    const encounterId = getStepEncounterId(step, activeQuest);
    if (step && (step.type === "choice" || encounterId)) {
        // Prevent story-branching choices from triggering automatically in the void.
        // They must be triggered at the NPC.
        if (isSpecialBranchingQuest(questId) && !activeQuest.atNpc) {
            // Do not pop up the dialog. Instead, log that they need to return.
            addLog(`[!] NARRATIVE EVENT READY: Return to the sector liaison/NPC in their district to proceed with '${quest.title}'.`);
            return;
        }
        if (encounterId) {
            // A fight bound to a planet is offered there, by exploring (getPendingEncounter).
            if (!isOnQuestPlanet(quest, state.currentLocation)) return;
            offerEncounter(questId);
        } else {
            showBranchingChoiceDialog(questId, step);
        }
    }
}

/**
 * The first active quest of this giver that waits for a choice, or null.
 * The choice pops up only once, when its step begins, so a reload can lose it: the giver brings it up again.
 */
export function getWaitingChoice(giverId) {
    if (!state.character) return null;
    const waiting = Object.entries(state.character.activeQuests).find(([questId, activeQuest]) => {
        const quest = quests[questId];
        const step = quest?.steps?.[activeQuest.currentStep || 0];
        if (quest?.giver?.id !== giverId || step?.type !== 'choice') return false;
        return !getStepEncounterId(step, activeQuest) || isOnQuestPlanet(quest, state.currentLocation);
    });
    return waiting ? waiting[0] : null;
}

/**
 * Show the choice (or the fight before it) that getWaitingChoice found.
 */
export function resumeChoice(questId) {
    state.character.activeQuests[questId].atNpc = true;
    triggerChoiceStepIfActive(questId);
}

function isSpecialBranchingQuest(questId) {
    return questId === "quest_branch_01" || questId === "story_act2_fed" || questId === "story_act2_cor" || questId === "story_act2_syn" || questId === "story_act3";
}

function isOnQuestPlanet(quest, locationId) {
    return !quest.requiredPlanet || quest.requiredPlanet === locationId;
}

/**
 * The encounter id a step is waiting on: an encounter step, or a choice step whose
 * encounterBefore fight is not done yet. null when the step needs no fight.
 */
function getStepEncounterId(step, activeQuest) {
    if (!step) return null;
    if (step.type === 'encounter') return step.encounter;
    if (step.type === 'choice' && step.encounterBefore && !activeQuest.encounterDone) return step.encounterBefore;
    return null;
}

/**
 * Show the briefing for the quest's pending encounter, with Engage / Not yet.
 */
export function offerEncounter(questId) {
    const quest = quests[questId];
    const activeQuest = state.character?.activeQuests?.[questId];
    if (!quest || !activeQuest) throw new Error(`offerEncounter: quest '${questId}' is not active`);
    if (!isOnQuestPlanet(quest, state.currentLocation)) {
        throw new Error(`offerEncounter: quest '${questId}' fights at ${quest.requiredPlanet}, not ${state.currentLocation}`);
    }

    const encounterId = getStepEncounterId(quest.steps[activeQuest.currentStep || 0], activeQuest);
    if (!encounterId) throw new Error(`offerEncounter: quest '${questId}' has no pending encounter`);

    const encounter = ENCOUNTERS[encounterId];
    if (!encounter) throw new Error(`offerEncounter: unknown encounter '${encounterId}'`);
    if (!encounter.title || !encounter.briefing) {
        throw new Error(`offerEncounter: encounter '${encounterId}' needs a title and briefing`);
    }

    lastOfferedFight = questId;
    showDialog(encounter.title, encounter.briefing, [
        { text: deps.theme.tToken('combatEngage'), action: () => deps.combat.startEncounter(encounterId, { questId }) },
        { text: deps.theme.tToken('combatNotYet'), action: () => addLog('The fight waits; explore to engage.') }
    ], { enemy: leadEnemyName(encounter) });
}

/**
 * Whether an active quest waits for a fight that exploring brings up.
 * Branching quests are excluded: they offer their fight at their NPC.
 */
export function isFightWaiting(questId) {
    const quest = quests[questId];
    const activeQuest = state.character.activeQuests[questId];
    if (!quest?.steps || isSpecialBranchingQuest(questId)) return false;
    return getStepEncounterId(quest.steps[activeQuest.currentStep || 0], activeQuest) !== null;
}

/**
 * An active quest with a fight waiting at this location, or null.
 * They take turns: after a fight was offered, the next one comes up.
 */
export function getPendingEncounter(locationId) {
    if (!state.character) return null;
    const waiting = Object.keys(state.character.activeQuests)
        .filter(id => isFightWaiting(id) && isOnQuestPlanet(quests[id], locationId));
    if (waiting.length === 0) return null;
    return { questId: waiting[(waiting.indexOf(lastOfferedFight) + 1) % waiting.length] };
}

/**
 * Apply the outcome of a fight the controller started with this questId.
 * @param {'win'|'lose'|'setback'} result
 * @param {string} encounterId the encounter that just ended
 */
export function resolveEncounterStep(questId, result, encounterId) {
    if (typeof encounterId !== 'string' || !encounterId) {
        throw new Error('resolveEncounterStep: encounterId is required');
    }
    if (!['win', 'lose', 'setback'].includes(result)) {
        throw new Error(`resolveEncounterStep: unknown result '${result}'`);
    }
    const quest = quests[questId];
    const activeQuest = state.character?.activeQuests?.[questId];
    if (!quest || !activeQuest) return;

    const step = quest.steps[activeQuest.currentStep || 0];
    // Any other fight came from a choice's triggerCombat: the quest has already advanced past it.
    if (getStepEncounterId(step, activeQuest) !== encounterId) {
        triggerChoiceStepIfActive(questId);
        return;
    }
    if (result === 'setback') return;

    if (step.type === 'encounter') {
        if (result === 'win') {
            completeStep(questId);
        } else {
            activeQuest.progress = 0;
            setCurrentStep(activeQuest, activeQuest.currentStep + 1);
            advanceToVisibleStep(questId);
            if (activeQuest.currentStep >= quest.steps.length) {
                completeQuest(questId);
            } else {
                updateUI();
                triggerChoiceStepIfActive(questId);
            }
        }
    } else {
        activeQuest.encounterDone = true;
        triggerChoiceStepIfActive(questId);
    }
}

/**
 * Evaluate choice results and update state accordingly
 */
export function evaluateChoice(questId, choiceIndex) {
    if (!state.character || !state.character.activeQuests[questId]) return;

    const quest = quests[questId];
    const activeQuest = state.character.activeQuests[questId];
    const currentStepIndex = activeQuest.currentStep || 0;
    const step = quest.steps[currentStepIndex];

    if (!step || step.type !== 'choice') return;

    const choice = step.choices[choiceIndex];
    if (!choice) return;
    if (choice.triggerCombat && !choice.triggerCombat.encounter) {
        throw new Error(`Quest '${questId}' step ${currentStepIndex} choice ${choiceIndex}: triggerCombat needs an encounter id`);
    }

    if (!checkChoiceRequirements(choice.requires)) {
        addLog("❌ Check failed. You do not meet the requirements.");
        return;
    }

    addLog(`Choice selected: ${choice.text}`);
    const isFinale = getBaseQuestId(questId) === "story_act3";

    // Helper to apply all choice consequences
    const applyChoiceConsequences = (nextStepVal) => {
        // Track world flags for Act III endings
        if (isFinale && currentStepIndex === 0 && state.worldFlags) {
            if (nextStepVal === 1) {
                state.worldFlags.endingReached = "federation";
                state.worldFlags.factionSway = "federation";
            } else if (nextStepVal === 2) {
                state.worldFlags.endingReached = "corsairs";
                state.worldFlags.factionSway = "corsairs";
            } else if (nextStepVal === 3) {
                state.worldFlags.endingReached = "syndicate";
                state.worldFlags.factionSway = "syndicate";
            } else if (nextStepVal === 4) {
                state.worldFlags.endingReached = "coalition";
                state.worldFlags.factionSway = "coalition";
            }
        }

        // Intercept Act III ending sequence to trigger the theatrical epilogue crawl
        if (isFinale && nextStepVal === 5 && state.character.storyline && !state.character.storyline.crawled) {
            let endingType = "coalition";
            if (currentStepIndex === 1) endingType = "federation";
            else if (currentStepIndex === 2) endingType = "corsairs";
            else if (currentStepIndex === 3) endingType = "syndicate";
            
            if (deps.ui && deps.ui.showEpilogueCrawl) {
                state.character.storyline.crawled = true;
                deps.ui.showEpilogueCrawl(endingType, () => {
                    applyChoiceConsequences(5);
                });
                return;
            }
        }

        // Grant choice rewards
        if (choice.rewards) {
            if (choice.rewards.xp) {
                const gainXpFn = deps?.character?.gainXp;
                if (gainXpFn) {
                    gainXpFn(choice.rewards.xp);
                } else {
                    state.character.xp += choice.rewards.xp;
                }
                addLog(`Choice Reward: +${choice.rewards.xp} XP`);
            }
            if (choice.rewards.credits) {
                state.character.credits = (state.character.credits || 0) + choice.rewards.credits;
                addLog(`Choice Reward: +${choice.rewards.credits} credits`);
            }
            if (choice.rewards.items) {
                choice.rewards.items.forEach(item => {
                    state.inventory.push(item);
                    addLog(`Choice Reward: +1 ${item}`);
                });
            }
        }

        // Apply Faction reputation
        applyReputation(choice.reputation);

        // Apply NPC disposition
        if (choice.disposition && state.character.npcs) {
            for (const [npcId, amount] of Object.entries(choice.disposition)) {
                if (state.character.npcs[npcId]) {
                    state.character.npcs[npcId].disposition = (state.character.npcs[npcId].disposition || 0) + amount;
                    state.character.npcs[npcId].disposition = Math.max(-100, Math.min(100, state.character.npcs[npcId].disposition));
                    const sign = amount >= 0 ? '+' : '';
                    addLog(`Disposition: ${npcId.toUpperCase()} ${sign}${amount}`);
                }
            }
        }

        // Apply companion trust
        if (choice.companionTrust && state.companions) {
            const activeComp = state.activeCompanion;
            if (activeComp && choice.companionTrust[activeComp] !== undefined) {
                const amount = choice.companionTrust[activeComp];
                if (state.companions[activeComp]) {
                    state.companions[activeComp].trust = (state.companions[activeComp].trust || 0) + amount;
                    const sign = amount >= 0 ? '+' : '';
                    addLog(`👥 Companion Trust: ${activeComp.toUpperCase()} ${sign}${amount}`);
                }
            }
        }

        // Apply memory flags
        if (choice.memoryFlags && state.character.npcs) {
            choice.memoryFlags.forEach(flag => {
                const npcId = flag.split('_')[0];
                if (state.character.npcs[npcId]) {
                    if (!state.character.npcs[npcId].memoryFlags.includes(flag)) {
                        state.character.npcs[npcId].memoryFlags.push(flag);
                    }
                }
            });
        }

        // Apply successor quests if any
        if (choice.successorQuests && state.character.storyline) {
            const alignment = state.character.storyline.alignment || "neutral";
            const nextQ = choice.successorQuests.default || choice.successorQuests[alignment] || Object.values(choice.successorQuests)[0];
            state.character.storyline.nextQuestId = nextQ;
            
            // Set alignment if choice sets faction rep
            if (choice.reputation) {
                const highestRepFaction = Object.entries(choice.reputation).reduce((a, b) => b[1] > a[1] ? b : a, ["neutral", 0])[0];
                if (highestRepFaction !== "neutral") setAlignment(highestRepFaction);
            }
        }

        if (choice.alignment) setAlignment(choice.alignment);

        if (choice.log) {
            addLog(choice.log);
        }

        const triggerCombatData = choice.triggerCombat;

        applyQuestFlagWrites(choice);

        if (deps.companions && deps.companions.companionInterject) {
            deps.companions.companionInterject(choice);
        }

        // Advance step
        activeQuest.progress = 0;
        setCurrentStep(activeQuest, nextStepVal);
        advanceToVisibleStep(questId);

        addLog(`✅ Quest Choice Processed!`);

        // Check if quest completed
        if (activeQuest.currentStep >= quest.steps.length) {
            completeQuest(questId);
        } else {
            updateUI();
            // The fight comes first; resolveEncounterStep offers the new step afterwards
            if (!triggerCombatData) {
                // Trigger new step immediately if it is a choice step
                triggerChoiceStepIfActive(questId);
            }
        }

        // Trigger combat if specified
        if (triggerCombatData) {
            setTimeout(() => {
                deps.combat.startEncounter(triggerCombatData.encounter, { questId });
            }, 150);
        }
    };

    // If the choice has a roll specification
    const rollSpec = choice.roll;
    if (rollSpec) {
        const attrName = rollSpec.attribute;
        const dc = rollSpec.dc;
        const attrVal = getEffectiveAttribute(attrName);
        const modifier = Math.floor(attrVal / 2);
        const d20 = Math.floor(Math.random() * 20) + 1;
        const total = d20 + modifier;
        const isSuccess = total >= dc;
        const nextStepVal = isSuccess ? rollSpec.successStep : rollSpec.failureStep;

        const executeCommit = () => {
            const sign = modifier >= 0 ? '+' : '';
            addLog(`🎲 ROLL RESULT: Rolled ${d20} ${sign}${modifier} = ${total} (VS. DC ${dc}) -> ${isSuccess ? 'SUCCESS' : 'FAILURE'}!`);
            applyChoiceConsequences(nextStepVal);
        };

        if (deps.ui && deps.ui.showDialogueRoll) {
            deps.ui.showDialogueRoll({
                attribute: attrName,
                dc: dc,
                rollValue: d20,
                modifier: modifier,
                total: total,
                isSuccess: isSuccess,
                onComplete: executeCommit
            });
        } else {
            executeCommit();
        }
    } else {
        const nextStepVal = choice.nextStepIndex !== undefined ? choice.nextStepIndex : (currentStepIndex + 1);
        applyChoiceConsequences(nextStepVal);
    }
}

/**
 * Class/role gating shared by getAvailableQuests and getJobBoardQuests.
 * Returns false for quests that should be hidden from the given role:
 *  - a generic base quest when a class-specific variant exists for this role
 *  - a class-specific variant whose class does not match this role
 */
export function passesRoleGating(q, role) {
    // Filter out base quests that have a class variant for this role
    if (quests[`${q.id}_${role}`]) return false;

    // Role gating for class-specific variants
    if (q.id.endsWith("_warrior") && role !== "warrior") return false;
    if (q.id.endsWith("_rogue") && role !== "rogue") return false;
    if (q.id.endsWith("_scientist") && role !== "scientist") return false;

    return true;
}

/**
 * Get all available quests (filtered by planet/derelict/faction)
 */
export function getAvailableQuests() {
    if (!state.character) return [];

    const role = (state.character.role || "Warrior").toLowerCase();

    return Object.values(quests).filter(q => {
        if (!passesRoleGating(q, role)) return false;

        // Not active or completed
        if (state.character.activeQuests[q.id] || state.character.completedQuests.includes(q.id)) return false;

        // Loyalty quests are accepted directly in the Crew Cabin UI
        if (q.id.startsWith("loyalty_")) return false;

        // Planet Gating
        if (q.requiredPlanet && q.requiredPlanet !== state.currentLocation) return false;

        // Derelict Gating
        if (q.derelictOnly && (!state.derelict || !state.derelict.active)) return false;

        // Faction Standing Gating
        if (q.requiredFaction && state.character.factions) {
            const { faction, min } = q.requiredFaction;
            if ((state.character.factions[faction] || 0) < min) return false;
        }

        if (q.requiredFlags && !checkChoiceRequirements(q.requiredFlags)) return false;
        if (q.showIf && !checkChoiceRequirements(q.showIf)) return false;

        return true;
    });
}

/**
 * Apply a quest item to progress a quest
 */
export function applyQuestItem(itemName) {
    if (!state.character) return false;

    let itemUsed = false;

    Object.keys(state.character.activeQuests).forEach(questId => {
        if (itemUsed) return; // Only use for one quest at a time

        const quest = quests[questId];
        if (!quest) return;

        let targetType = quest.type;
        let targetTarget = quest.target;
        let targetAmount = quest.amount;

        // Handle multi-step
        const activeQuest = state.character.activeQuests[questId];
        if (quest.steps && quest.steps.length > 0) {
            const currentStepIndex = activeQuest.currentStep || 0;
            if (currentStepIndex < quest.steps.length) {
                const step = quest.steps[currentStepIndex];
                targetType = step.type;
                targetTarget = step.target;
                targetAmount = step.amount;
            }
        }

        // Check if item matches quest target
        if (targetTarget === itemName) {
            const currentProgress = activeQuest.progress;

            if (currentProgress < targetAmount) {
                // Use item
                checkQuestProgress(targetType, itemName, 1);

                // Remove from inventory
                const idx = state.inventory.indexOf(itemName);
                if (idx > -1) {
                    state.inventory.splice(idx, 1);
                }

                itemUsed = true;
                addLog(`Used ${itemName} for quest: ${quest.title}`);
            }
        }
    });

    return itemUsed;
}

/**
 * Generate a dynamic quest for a location
 */
export function generateDynamicQuest(locationId) {
    if (!state.character) return null;
    
    const id = `dynamic_${locationId}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const level = state.character.level || 1;
    
    const targets = {
        terra_prime: {
            enemies: ["Xenobot"],
            items: ["Scrap Metal", "Rusty Pipe"]
        },
        xylo_delta: {
            enemies: ["Plasmavore"],
            items: ["Sand Sample", "Ancient Shard"]
        },
        nebula_outpost: {
            enemies: ["Void Corsair Reaver"],
            items: ["Data Chip", "Alien Alloy"]
        },
        norkon_outpost: {
            enemies: ["Void Corsair Reaver", "Corsair Gunner"],
            items: ["Data Chip", "Energy Cell"]
        },
        inferno_ix: {
            enemies: ["Magma Elemental"],
            items: ["Titanium Ingot", "Scrap Metal"]
        },
        crio_prime: {
            enemies: ["Frost parasite"],
            items: ["Alien Crystal", "Bio-Gel"]
        },
        galactic_nexus: {
            enemies: ["Corsair Gunner", "Corsair Medic"],
            items: ["Data Chip", "Scrap Metal"]
        }
    };
    
    const locData = targets[locationId] || { enemies: ["Xenobot"], items: ["Scrap Metal"] };
    const questType = Math.random() < 0.5 ? "kill" : "collect";
    
    let target, amount, title, description, rewards;
    
    if (questType === "kill") {
        target = locData.enemies[Math.floor(Math.random() * locData.enemies.length)];
        amount = 2 + Math.floor(Math.random() * 2); // 2-3
        title = `Bounty: ${target}s`;
        description = `Defeat ${amount} ${target}s in this sector to maintain regional safety.`;
        rewards = {
            xp: 40 * level,
            items: Math.random() < 0.5 ? ["Energy Cell"] : ["Nano Stimpack"]
        };
    } else {
        target = locData.items[Math.floor(Math.random() * locData.items.length)];
        amount = 1 + Math.floor(Math.random() * 2); // 1-2
        title = `Acquisition: ${target}`;
        description = `Collect and turn in ${amount} ${target}(s) for scientific analysis.`;
        rewards = {
            xp: 35 * level,
            items: Math.random() < 0.5 ? ["Energy Cell"] : ["Nano Stimpack"]
        };
    }
    
    const newQuest = {
        id,
        title,
        description,
        type: questType,
        target,
        amount,
        rewards,
        isMainStory: false,
        requiredPlanet: locationId,
        isDynamic: true
    };
    
    // Inject into global quests dataset
    quests[id] = newQuest;
    return newQuest;
}

/**
 * Bounties are made up during play, so a save brings the accepted ones along.
 */
export function restoreBounties(character) {
    if (character.bounties) Object.assign(quests, character.bounties);
}

/**
 * Get available quests for the Job Board on the current location
 */
export function getJobBoardQuests() {
    if (!state.character) return [];
    
    const currentLocation = state.currentLocation;
    const role = (state.character.role || "Warrior").toLowerCase();

    // Find all non-active, non-completed quests for current planet
    let available = Object.values(quests).filter(q => {
        if (!passesRoleGating(q, role)) return false;
        if (state.character.activeQuests[q.id] || state.character.completedQuests.includes(q.id)) return false;
        if (q.requiredPlanet && q.requiredPlanet !== currentLocation) return false;
        if (q.derelictOnly) return false;
        if (q.giver && getNpcAtPost(q.giver.id) !== q.giver.id) return false;

        // Loyalty quests are accepted directly in the Crew Cabin UI
        if (q.id.startsWith("loyalty_")) return false;
        
        // Only allow the first main story quest (story_01) on the Job Board or scans
        if (q.isMainStory) {
            const isFirstQuest = q.id === "story_01" || q.id.startsWith("story_01_");
            if (!isFirstQuest) return false;
        }

        // Faction Standing Gating
        if (q.requiredFaction && state.character.factions) {
            const { faction, min } = q.requiredFaction;
            if ((state.character.factions[faction] || 0) < min) return false;
        }

        if (q.requiredFlags && !checkChoiceRequirements(q.requiredFlags)) return false;
        if (q.showIf && !checkChoiceRequirements(q.showIf)) return false;

        return true;
    });

    // If fewer than 3 available, generate dynamic quests to fill the board to 3
    while (available.length < 3) {
        const dynQuest = generateDynamicQuest(currentLocation);
        if (dynQuest) {
            available.push(dynQuest);
        } else {
            break;
        }
    }
    
    return available;
}



