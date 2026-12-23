// Encounter data for the tactical combat engine. Pure data, no logic.
// Names must match data/enemies.js (enemies or bosses) exactly.
// Text marked DRAFT is a first pass for the owner to edit (voice: docs/lore.md).

// Written fights, keyed by id (EncounterDef: see systems/combat/encounter.js).
// A `leader` is the one strong enemy of a story fight: multipliers on its own health and attack, while the others drop to
// 0.6 strength. `enemy` and `wave` are positions, 0 unless given. Check changes with `node tools/story-balance.js`.
export const ENCOUNTERS = {
    // No onLose: the derelict handles defeat itself via failRun.
    derelict_void_sentinel: { id: 'derelict_void_sentinel', enemies: ['Void Sentinel Alpha'], faction: null },
    ambush_corsairs: { id: 'ambush_corsairs', enemies: ['Void Corsair Reaver', 'Corsair Gunner'], faction: 'corsairs' },
    ambush_federation: { id: 'ambush_federation', enemies: ['Federation Patrol Cruiser'], faction: 'federation' },
    ambush_bounty_hunter: { id: 'ambush_bounty_hunter', enemies: ['Void Corsair Bounty Hunter'], faction: 'corsairs' },

    // --- Main-story kill steps, now encounter steps. Class copies share an entry when their group is the same. ---
    // quest_001 and quest_003 are one-step contracts with no onLose: a loss is the setback and the step stays to retry.
    q001_landing_zone: {
        id: 'q001_landing_zone', faction: null,
        title: 'Landing Zone', // DRAFT
        briefing: 'Three Xenobots sweep the landing zone for unauthorized biological material. Clear them out.', // DRAFT
        enemies: ['Xenobot', 'Xenobot', 'Xenobot']
    },
    q003_plasmavore_nest: {
        id: 'q003_plasmavore_nest', faction: null,
        title: 'Plasmavore Nest', // DRAFT
        briefing: 'A Plasmavore pack is draining the colony grid. Burn out the nest. More will come to feed.', // DRAFT
        waves: [['Plasmavore', 'Plasmavore', 'Plasmavore'], ['Plasmavore', 'Plasmavore']]
    },
    story01_patrol: {
        id: 'story01_patrol', faction: null,
        title: 'The Scout', // DRAFT
        briefing: 'A lone Xenobot scout circles the signal source. Bring it down before it reports you.', // DRAFT
        enemies: ['Xenobot'],
        onLose: {
            text: 'The scout limps off into the trees, leaving scrap and scorch marks behind.', // DRAFT
            setFlags: { signal_scout_escaped: true }
        }
    },
    story01_patrol_warrior: {
        id: 'story01_patrol_warrior', faction: null,
        title: 'The Scouts', // DRAFT
        briefing: 'Two Xenobot scouts circle the signal source. Bring them down before they report you.', // DRAFT
        enemies: ['Xenobot', 'Xenobot'],
        onLose: {
            text: 'The scouts limp off into the trees, leaving scrap and scorch marks behind.', // DRAFT
            setFlags: { signal_scout_escaped: true }
        }
    },
    story01_patrol_rogue: {
        id: 'story01_patrol_rogue', faction: 'corsairs',
        title: 'The Corsair Scout', // DRAFT
        briefing: 'A Corsair scout reached the signal first and is stripping the wreck. Take it from him.', // DRAFT
        enemies: ['Void Corsair Reaver'],
        onLose: {
            text: 'The Reaver shoves you into the dirt and runs, dropping scrap as he goes.', // DRAFT
            setFlags: { signal_scout_escaped: true }
        }
    },
    branch01_sweep: {
        id: 'branch01_sweep', faction: null,
        title: 'Mainframe Sweep', // DRAFT
        briefing: 'Xenobots guard the crashed mainframe. Clear them before you salvage its data.', // DRAFT
        enemies: ['Xenobot', 'Xenobot'],
        leader: { hp: 2, attack: 1.6 },
        onLose: {
            text: 'The bots drive you off. When you creep back, the data package is scorched but readable.', // DRAFT
            setFlags: { telemetry_damaged: true }
        }
    },
    branch01_sweep_warrior: {
        id: 'branch01_sweep_warrior', faction: null,
        title: 'Mainframe Sweep', // DRAFT
        briefing: 'Xenobots guard the crashed mainframe, and their subnet is calling more. Clear both waves.', // DRAFT
        waves: [['Xenobot', 'Xenobot'], ['Xenobot', 'Xenobot']],
        leader: { wave: 1, hp: 1.3, attack: 1.8 },
        onLose: {
            text: 'The bots drive you off. When you creep back, the data package is scorched but readable.', // DRAFT
            setFlags: { telemetry_damaged: true }
        }
    },
    branch01_sweep_rogue: {
        id: 'branch01_sweep_rogue', faction: 'corsairs',
        title: 'Mainframe Sweep', // DRAFT
        briefing: 'Two Corsair Reavers are already looting the crashed mainframe. Drive them off.', // DRAFT
        enemies: ['Void Corsair Reaver', 'Void Corsair Reaver'],
        leader: { hp: 2, attack: 1.6 },
        onLose: {
            text: 'The Reavers take what they can carry. The data package they leave is scorched but readable.', // DRAFT
            setFlags: { telemetry_damaged: true }
        }
    },
    act1_perimeter: {
        id: 'act1_perimeter', faction: null,
        title: 'The Perimeter', // DRAFT
        briefing: 'A Xenobot patrol holds the perimeter around the encryption terminal. Break through.', // DRAFT
        enemies: ['Xenobot', 'Xenobot', 'Xenobot'],
        onLose: {
            text: 'The patrol pins you down, then loses interest. You slip through to the terminal, bruised. It has reported you.', // DRAFT
            setFlags: { perimeter_alert_raised: true }
        }
    },
    act1_perimeter_warrior: {
        id: 'act1_perimeter_warrior', faction: null,
        title: 'The Perimeter', // DRAFT
        briefing: 'Two Xenobot patrols hold the perimeter around the encryption terminal. Break through both.', // DRAFT
        waves: [['Xenobot', 'Xenobot', 'Xenobot'], ['Xenobot', 'Xenobot', 'Xenobot']],
        onLose: {
            text: 'The patrols pin you down, then lose interest. You slip through to the terminal, bruised. They have reported you.', // DRAFT
            setFlags: { perimeter_alert_raised: true }
        }
    },
    act1_perimeter_rogue: {
        id: 'act1_perimeter_rogue', faction: 'corsairs',
        title: 'The Perimeter', // DRAFT
        briefing: 'Corsair Reavers have staked a claim on the encryption terminal. Break through.', // DRAFT
        enemies: ['Void Corsair Reaver', 'Void Corsair Reaver', 'Void Corsair Reaver'],
        onLose: {
            text: 'The Reavers beat you down and leave you in the mud. You crawl to the terminal after they go. Word will spread.', // DRAFT
            setFlags: { perimeter_alert_raised: true }
        }
    },
    act2_fed_raiders: {
        id: 'act2_fed_raiders', faction: 'corsairs',
        title: 'Smuggler Patrol', // DRAFT
        briefing: 'Corsair raiders are running cargo past the Federation pickets. Shut them down.', // DRAFT
        enemies: ['Void Corsair Reaver', 'Void Corsair Reaver', 'Void Corsair Reaver'],
        leader: { hp: 2.6, attack: 1.6 },
        onLose: {
            text: "The raiders scatter with most of the cargo. Vance's troopers catch only their captain.", // DRAFT
            setFlags: { smuggler_cargo_lost: true }
        }
    },
    act2_fed_raiders_warrior: {
        id: 'act2_fed_raiders_warrior', faction: 'corsairs',
        title: 'Smuggler Patrol', // DRAFT
        briefing: 'Two raider crews are running cargo past the Federation pickets. Shut them both down.', // DRAFT
        waves: [
            ['Void Corsair Reaver', 'Void Corsair Reaver'],
            ['Void Corsair Reaver', 'Void Corsair Reaver']
        ],
        leader: { wave: 1, hp: 2, attack: 2 },
        onLose: {
            text: "The raiders scatter with most of the cargo. Vance's troopers catch only their captain.", // DRAFT
            setFlags: { smuggler_cargo_lost: true }
        }
    },
    act2_fed_raiders_scientist: {
        id: 'act2_fed_raiders_scientist', faction: null,
        title: 'Smuggler Patrol', // DRAFT
        briefing: 'The smugglers set hacked Xenobots to guard their landing site. Shut them down.', // DRAFT
        enemies: ['Xenobot', 'Xenobot', 'Xenobot'],
        leader: { hp: 2.6, attack: 1.6 },
        onLose: {
            text: "The bots hold until the smugglers lift off with most of the cargo. Vance's troopers catch only their captain.", // DRAFT
            setFlags: { smuggler_cargo_lost: true }
        }
    },

    // --- Main-story fights started by a quest choice's triggerCombat (every class copy shares one) ---
    act1_security_breach: {
        id: 'act1_security_breach', faction: null,
        title: 'Security Breach', // DRAFT
        briefing: 'The terminal locks down and wakes its defenses. A rogue security bot moves in, a repair drone at its back.', // DRAFT
        enemies: ['Xenobot', 'Repair Drone'],
        intro: { speaker: 'Terminal', text: 'UNAUTHORIZED BIOLOGICAL MATERIAL DETECTED. NEUTRALIZING.' }, // DRAFT
        beats: [
            { when: { enemyHpBelow: 0.5, enemy: 0 }, line: { speaker: 'Terminal', text: 'UNIT DAMAGED. REPAIR PROTOCOL ENGAGED.' } } // DRAFT
        ],
        environment: [
            {
                id: 'overload_terminal', label: 'Overload the terminal', // DRAFT
                ap: 2, roll: { attribute: 'intelligence', dc: 12 }, effect: { damageAll: 10, stunAll: true }
            }
        ],
        onWin: { setFlags: { act1_breach_contained: true } },
        onLose: {
            speaker: 'Terminal',
            text: 'The drones drive you off. You escape with half the data, and the terminal wipes its logs.', // DRAFT
            setFlags: { act1_terminal_wiped: true }
        }
    },
    act2_fed_hangar_ambush: {
        id: 'act2_fed_hangar_ambush', faction: 'corsairs',
        title: 'Ambush in the Hangar', // DRAFT
        briefing: 'Smuggler reinforcements storm the hangar to silence their captain. Secure the area.', // DRAFT
        enemies: ['Void Corsair Reaver', 'Void Corsair Reaver', 'Corsair Gunner'],
        leader: { hp: 2.6, attack: 1.8 },
        intro: { speaker: 'Corsair Reaver', text: 'Nobody talks to the Feds. Not the captain. Not you.' }, // DRAFT
        beats: [
            { when: { enemyHpBelow: 0.25, enemy: 0 }, line: { speaker: 'Corsair Reaver', text: 'Enough! I yield! I only fly cargo!' } }, // DRAFT
            { when: { enemyDefeated: 2 }, line: { speaker: 'Smuggler Captain', text: 'Shoot all you like. Nesta has a hundred more.' } } // DRAFT
        ],
        environment: [
            {
                id: 'drop_crane', label: 'Drop the cargo crane', // DRAFT
                ap: 2, roll: { attribute: 'strength', dc: 13 }, effect: { damageAll: 25 }
            }
        ],
        // Replaces the default surrender writes for this fight.
        surrender: {
            spare: { setFlags: { hangar_crew_spared: true }, reputation: { corsairs: 3 } },
            execute: { incFlags: { executions: 1 }, reputation: { corsairs: -3, federation: 1 } },
            interrogate: { setFlags: { hangar_crew_questioned: true } }
        },
        onWin: { setFlags: { hangar_held: true } },
        onLose: {
            speaker: 'Corsair Reaver',
            text: 'Too slow, Fed. The reinforcements drag their captain onto a shuttle and burn for orbit.', // DRAFT
            setFlags: { reaver_escaped: true }
        }
    },
    act2_cor_security_overload: {
        id: 'act2_cor_security_overload', faction: null,
        title: 'Security Overload', // DRAFT
        briefing: 'The vault alarms trip and customs drones seal the exits, a repair drone keeping them in the fight. Fight your way out.', // DRAFT
        enemies: ['Xenobot', 'Xenobot', 'Repair Drone'],
        leader: { hp: 1.5, attack: 1.4 },
        intro: { speaker: 'Vault Security', text: 'CUSTOMS BREACH. VAULT SEALED. LETHAL FORCE AUTHORIZED.' }, // DRAFT
        beats: [
            { when: { round: 3 }, line: { speaker: 'Nesta', text: 'That alarm is pulling every patrol in the canyon. Move!' } } // DRAFT
        ],
        environment: [
            {
                id: 'vent_coolant', label: 'Vent the vault coolant', // DRAFT
                ap: 2, roll: { attribute: 'agility', dc: 12 }, effect: { stunAll: true }
            }
        ],
        onWin: { setFlags: { customs_vault_escaped: true } },
        onLose: {
            speaker: 'Nesta',
            text: "Nesta's crew drags you out through a vent shaft. The Federation now has your face on file.", // DRAFT
            setFlags: { fed_customs_wanted: true }
        }
    },
    act2_syn_radiation_purge: {
        id: 'act2_syn_radiation_purge', faction: null,
        title: 'Radiation Purge', // DRAFT
        briefing: 'The overloaded core floods the level with radiation. Something molten crawls out, and the maintenance drones turn on you.', // DRAFT
        enemies: ['Xenobot', 'Repair Drone', 'Magma Elemental'],
        leader: { enemy: 2, hp: 1, attack: 0.9 },
        intro: { speaker: 'Thorne', text: 'Containment is gone! Put that thing down before it reaches the reactor!' }, // DRAFT
        beats: [
            { when: { enemyHpBelow: 0.5, enemy: 2 }, line: { speaker: 'Thorne', text: 'It is shedding heat. Do not stand next to it when it goes.' } } // DRAFT
        ],
        environment: [
            {
                id: 'flood_coolant', label: 'Flood the core with coolant', // DRAFT
                ap: 2, roll: { attribute: 'intelligence', dc: 13 }, effect: { damageAll: 20 }
            }
        ],
        onWin: { setFlags: { norkon_core_contained: true } },
        onLose: {
            speaker: 'Thorne',
            text: 'Bulkheads slam shut. Thorne vents the whole level, and a year of research with it.', // DRAFT
            setFlags: { norkon_core_vented: true }
        }
    },

    // --- Finales: encounterBefore on the step before each path's turn-in (every class copy shares one) ---
    act2_fed_finale: {
        id: 'act2_fed_finale', faction: null,
        title: 'Overlord Xylar', // DRAFT
        briefing: 'The smugglers answered to someone. In the old weapon depot, Overlord Xylar wakes his war machines.', // DRAFT
        enemies: ['Overlord Xylar', 'Xenobot', 'Xenobot'],
        leader: { hp: 1, attack: 1.8 },
        intro: { speaker: 'Overlord Xylar', text: 'You broke my smuggling ring, little patrol. Now meet the hand that fed it.' }, // DRAFT
        phaseLines: {
            1: { speaker: 'Overlord Xylar', text: 'You draw my blood? Then hear my price before I draw yours.' } // DRAFT
        },
        // The one boss deal: accepting ends the fight as a win, with Xylar alive and the Federation displeased.
        offer: {
            atPhase: 1,
            text: 'Xylar holds his strike. "Walk away. Tell Vance I am dead, and half this depot is yours."', // DRAFT
            accept: { outcome: 'win', setFlags: { xylar_bargain: true }, reputation: { federation: -10 } },
            decline: {}
        },
        onWin: { setFlags: { terra_depot_secured: true } },
        onLose: {
            speaker: 'Overlord Xylar',
            text: "Xylar leaves you in the dust and hauls the depot's weapon cores off-world.", // DRAFT
            setFlags: { xylar_escaped: true }
        }
    },
    act2_cor_finale: {
        id: 'act2_cor_finale', faction: null,
        title: 'The Great Sandworm', // DRAFT
        briefing: "Your convoy's engines thrum across the canyon floor. Under the dunes, something vast follows the vibration.", // DRAFT
        enemies: ['The Great Sandworm'],
        leader: { hp: 1, attack: 2.4 },
        intro: { speaker: 'Nesta', text: 'That is no dune moving. Kill it, or it eats the convoy.' }, // DRAFT
        phaseLines: {
            1: { speaker: 'Nesta', text: 'It went under! Watch the sand for the next strike!' } // DRAFT
        },
        onWin: { setFlags: { great_sandworm_slain: true } },
        onLose: {
            speaker: 'Nesta',
            text: 'The worm swallows two cargo skiffs whole. Nesta pulls you out, and she will not forget the loss.', // DRAFT
            setFlags: { convoy_skiffs_lost: true }
        }
    },
    act2_syn_finale: {
        id: 'act2_syn_finale', faction: 'corsairs',
        title: 'Raid on the Singularity Lab', // DRAFT
        briefing: "Word of the charged drive has reached the Corsairs. A raiding crew lands on the lab's pad to take it.", // DRAFT
        enemies: ['Void Corsair Reaver', 'Corsair Gunner', 'Corsair Medic'],
        leader: { hp: 2.4, attack: 1.2 },
        intro: { speaker: 'Thorne', text: 'Corsairs on the landing pad. They want the drive. They do not get the drive.' }, // DRAFT
        beats: [
            { when: { enemyDefeated: 2 }, line: { speaker: 'Corsair Reaver', text: 'Medic is down! Grab what you can and run!' } } // DRAFT
        ],
        onWin: { setFlags: { singularity_drive_held: true } },
        onLose: {
            speaker: 'Thorne',
            text: 'The raiders tear two quantum cores out of the drive and run. Thorne rebuilds it, slowly.', // DRAFT
            setFlags: { singularity_drive_raided: true }
        }
    },
    act3_summit_guardian: {
        id: 'act3_summit_guardian', faction: null,
        title: 'The Summit Under Siege', // DRAFT
        briefing: 'The station lights die before the first vote. Void Stalkers pour in from the nebula, the Alpha at their head.', // DRAFT
        enemies: ['Void Stalker Alpha', 'Void Stalker'],
        intro: { speaker: 'Summit Delegate', text: 'Something is in the vents! Seal the chamber!' }, // DRAFT
        // Phase 1 is the Alpha's Cloaked phase: its intents go hidden.
        phaseLines: {
            1: { speaker: 'Summit Delegate', text: 'It vanished! It is still in here. I can hear it breathing!' } // DRAFT
        },
        onWin: { setFlags: { summit_defended: true } },
        onLose: {
            speaker: 'Summit Delegate',
            text: 'The Stalkers drag two delegates into the dark before the station guns drive them off. The summit goes on, shaken.', // DRAFT
            setFlags: { summit_delegates_taken: true }
        }
    }
};

// Random-encounter groups per location. Weights are relative pick odds.
export const RANDOM_GROUPS = {
    terra_prime: [
        { id: 'terra_prime_xenobots', enemies: ['Xenobot', 'Xenobot'], faction: null, weight: 3 },
        { id: 'terra_prime_plasmavore', enemies: ['Plasmavore'], faction: null, weight: 3 },
        { id: 'terra_prime_xenobot_repair', enemies: ['Xenobot', 'Xenobot', 'Repair Drone'], faction: null, weight: 2 }
    ],
    xylo_delta: [
        { id: 'xylo_delta_sand_worm', enemies: ['Sand Worm'], faction: null, weight: 3 },
        { id: 'xylo_delta_plasmavores', enemies: ['Plasmavore', 'Plasmavore'], faction: null, weight: 3 },
        { id: 'xylo_delta_worm_and_plasmavore', enemies: ['Sand Worm', 'Plasmavore'], faction: null, weight: 1 }
    ],
    nebula_outpost: [
        { id: 'nebula_outpost_nano_swarms', enemies: ['Nano Swarm', 'Nano Swarm'], faction: null, weight: 3 },
        { id: 'nebula_outpost_void_stalker', enemies: ['Void Stalker'], faction: null, weight: 2 },
        { id: 'nebula_outpost_xenobot_repair', enemies: ['Xenobot', 'Xenobot', 'Repair Drone'], faction: null, weight: 2 },
        { id: 'nebula_outpost_reavers', enemies: ['Void Corsair Reaver', 'Void Corsair Reaver', 'Corsair Medic'], faction: 'corsairs', weight: 2 }
    ],
    norkon_outpost: [
        { id: 'norkon_outpost_reavers', enemies: ['Void Corsair Reaver', 'Void Corsair Reaver'], faction: 'corsairs', weight: 3 },
        { id: 'norkon_outpost_raiding_party', enemies: ['Void Corsair Reaver', 'Corsair Gunner', 'Corsair Medic'], faction: 'corsairs', weight: 2 },
        { id: 'norkon_outpost_patrol', enemies: ['Federation Patrol Cruiser'], faction: 'federation', weight: 1 }
    ],
    inferno_ix: [
        { id: 'inferno_ix_magma_elemental', enemies: ['Magma Elemental'], faction: null, weight: 3 },
        { id: 'inferno_ix_ashen_hulk', enemies: ['Ashen Hulk'], faction: null, weight: 2 },
        { id: 'inferno_ix_magma_pair', enemies: ['Magma Elemental', 'Magma Elemental'], faction: null, weight: 2 }
    ],
    crio_prime: [
        { id: 'crio_prime_parasites', enemies: ['Frost parasite', 'Frost parasite'], faction: null, weight: 3 },
        { id: 'crio_prime_cryo_drake', enemies: ['Cryo Drake'], faction: null, weight: 2 },
        { id: 'crio_prime_drake_and_parasite', enemies: ['Cryo Drake', 'Frost parasite'], faction: null, weight: 1 }
    ],
    // No native enemies. The syndicate group borrows the bounty hunter, the closest human mercenary enemy.
    galactic_nexus: [
        { id: 'galactic_nexus_corsair_crew', enemies: ['Corsair Gunner', 'Corsair Medic'], faction: 'corsairs', weight: 3 },
        { id: 'galactic_nexus_syndicate_hunter', enemies: ['Void Corsair Bounty Hunter'], faction: 'syndicate', weight: 3 },
        { id: 'galactic_nexus_patrol', enemies: ['Federation Patrol Cruiser'], faction: 'federation', weight: 1 }
    ],
    derelict: [
        { id: 'derelict_drones', enemies: ['Derelict Security Drone', 'Repair Drone'], faction: null, weight: 3 },
        { id: 'derelict_infestation', enemies: ['Infestation Swarm', 'Mutated Crewmate'], faction: null, weight: 3 },
        { id: 'derelict_shade', enemies: ['Eldritch Shade'], faction: null, weight: 2 },
        { id: 'derelict_boarders', enemies: ['Void Corsair Raider', 'Corsair Medic'], faction: 'corsairs', weight: 2 }
    ]
};
