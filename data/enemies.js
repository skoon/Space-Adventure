export const enemies = [
  { name: "Xenobot", hp: 65, attack: 12, defense: 4, locations: ["terra_prime", "nebula_outpost"], drops: ["Scrap Metal", "Energy Cell"],
    role: "striker", moves: [
      { id: "pulse_shot", kind: "attack", label: "Pulse Shot", multiplier: 1.0, target: "weakest", weight: 3 },
      { id: "servo_burst", kind: "multi", label: "Servo Burst", hits: 2, multiplier: 0.6, target: "player", weight: 2 },
      { id: "overcharge_beam", kind: "heavy", label: "Overcharge Beam", multiplier: 2.2, chargeRounds: 1, target: "player", weight: 2 } // DRAFT name
    ] },
  { name: "Plasmavore", hp: 55, attack: 14, defense: 3, locations: ["terra_prime", "xylo_delta"], drops: ["Alien Crystal"],
    role: "striker", moves: [
      { id: "acid_spit", kind: "attack", label: "Acid Spit", multiplier: 1.0, target: "player", weight: 3 },
      { id: "plasma_lash", kind: "multi", label: "Plasma Lash", hits: 2, multiplier: 0.6, target: "weakest", weight: 2 }
    ] },
  { name: "Nano Swarm", hp: 45, attack: 10, defense: 2, locations: ["nebula_outpost"], drops: ["Nano Stimpack", "Scrap Metal"],
    role: "striker", moves: [
      { id: "swarm_sting", kind: "multi", label: "Swarm Sting", hits: 3, multiplier: 0.4, target: "weakest", weight: 3 },
      { id: "nano_bite", kind: "attack", label: "Nano Bite", multiplier: 1.0, target: "player", weight: 2 }
    ] },
  { name: "Sand Worm", hp: 140, attack: 18, defense: 6, locations: ["xylo_delta"], drops: ["Sand Sample", "Ancient Shard"],
    role: "brute", moves: [
      { id: "tail_slam", kind: "attack", label: "Tail Slam", multiplier: 1.0, target: "player", weight: 3 },
      { id: "burrow_strike", kind: "heavy", label: "Burrow Strike", multiplier: 1.8, chargeRounds: 1, target: "player", weight: 1 }
    ] },
  { name: "Void Stalker", hp: 95, attack: 22, defense: 4, locations: ["nebula_outpost"], drops: ["Alien Alloy", "Data Chip"],
    role: "striker", moves: [
      { id: "shadow_claw", kind: "attack", label: "Shadow Claw", multiplier: 1.0, target: "weakest", weight: 3 },
      { id: "rending_pounce", kind: "heavy", label: "Rending Pounce", multiplier: 1.7, chargeRounds: 1, target: "player", weight: 1 },
      { id: "void_charge", kind: "attack", label: "Void Charge", multiplier: 1.5, target: "player",
        once: true, when: { selfHpBelow: 0.5 }, effect: { attackBuff: 8 } }
    ] },
  // Derelict Specific Enemies
  { name: "Derelict Security Drone", hp: 75, attack: 16, defense: 6, locations: ["derelict"], drops: ["Circuit Board", "Scrap Metal"],
    role: "striker", moves: [
      { id: "laser_burst", kind: "attack", label: "Laser Burst", multiplier: 1.0, target: "player", weight: 3 },
      { id: "suppressing_fire", kind: "multi", label: "Suppressing Fire", hits: 3, multiplier: 0.45, target: "weakest", weight: 2 }
    ] },
  { name: "Infestation Swarm", hp: 55, attack: 14, defense: 2, locations: ["derelict"], drops: ["Bio-Gel", "Alien Crystal"],
    role: "striker", moves: [
      { id: "gnaw", kind: "multi", label: "Gnaw", hits: 3, multiplier: 0.4, target: "weakest", weight: 3 },
      { id: "swarm_surge", kind: "attack", label: "Swarm Surge", multiplier: 1.1, target: "player", weight: 2 }
    ] },
  { name: "Mutated Crewmate", hp: 85, attack: 18, defense: 4, locations: ["derelict"], drops: ["Rusty Pipe", "Medical Synthesizer"],
    role: "brute", moves: [
      { id: "pipe_swing", kind: "attack", label: "Pipe Swing", multiplier: 1.0, target: "player", weight: 3 },
      { id: "frenzied_smash", kind: "heavy", label: "Frenzied Smash", multiplier: 1.8, chargeRounds: 1, target: "player", weight: 1 }
    ] },
  { name: "Void Corsair Raider", hp: 100, attack: 24, defense: 5, locations: ["derelict"], drops: ["Energy Cell", "Titanium Ingot"],
    role: "brute", surrender: true, moves: [
      { id: "cutlass_slash", kind: "attack", label: "Cutlass Slash", multiplier: 1.0, target: "player", weight: 3 },
      { id: "boarding_charge", kind: "heavy", label: "Boarding Charge", multiplier: 1.8, chargeRounds: 1, target: "player", weight: 1 }
    ] },
  // Inferno-IX Enemies
  { name: "Magma Elemental", hp: 90, attack: 16, defense: 4, locations: ["inferno_ix"], drops: ["Plasma Core", "Energy Cell"],
    role: "brute", onDeath: { damage: 15, target: "player", applyStatus: { type: "burn", damage: 8, duration: 2 } },
    moves: [
      { id: "molten_fist", kind: "attack", label: "Molten Fist", multiplier: 1.0, target: "player", weight: 3 },
      { id: "eruption", kind: "heavy", label: "Eruption", multiplier: 1.7, chargeRounds: 1, target: "player", weight: 1 }
    ] },
  { name: "Ashen Hulk", hp: 150, attack: 14, defense: 8, locations: ["inferno_ix"], drops: ["Titanium Ingot", "Alien Alloy"],
    role: "brute", resistances: { Thermal: 0.5, Plasma: 0.5, Cryo: 1.5 },
    moves: [
      { id: "ash_club", kind: "attack", label: "Ash Club", multiplier: 1.0, target: "player", weight: 3 },
      { id: "cinder_crush", kind: "heavy", label: "Cinder Crush", multiplier: 2.0, chargeRounds: 1, target: "player", weight: 1 },
      { id: "molten_rage", kind: "attack", label: "Molten Rage", multiplier: 1.4, target: "player",
        once: true, when: { selfHpBelow: 0.5 }, effect: { attackBuff: 6 } }
    ] },
  // Crio-Prime Enemies
  { name: "Frost parasite", hp: 70, attack: 12, defense: 3, locations: ["crio_prime"], drops: ["Nano Stimpack", "Bio-Gel"],
    role: "controller", moves: [
      { id: "chitin_lash", kind: "attack", label: "Chitin Lash", multiplier: 1.0, target: "player", weight: 3 },
      { id: "numbing_drain", kind: "debuff", label: "Numbing Drain", target: "player", weight: 2, effect: { apDrain: 1 } }
    ] },
  { name: "Cryo Drake", hp: 120, attack: 20, defense: 6, locations: ["crio_prime"], drops: ["Alien Crystal", "Titanium Ingot"],
    role: "brute", moves: [
      { id: "claw_swipe", kind: "attack", label: "Claw Swipe", multiplier: 1.0, target: "player", weight: 3 },
      { id: "freezing_bite", kind: "attack", label: "Freezing Bite", multiplier: 1.5, target: "player", weight: 1,
        effect: { applyStatus: { type: "frozen", duration: 1 } } },
      { id: "glacial_breath", kind: "heavy", label: "Glacial Breath", multiplier: 1.8, chargeRounds: 1, target: "player", weight: 1 },
      { id: "shatter_strike", kind: "attack", label: "Shatter Strike", multiplier: 2.0, target: "player", when: { playerStatus: "frozen" } }
    ] },
  // Additional Derelict / Anomaly Enemies
  { name: "Eldritch Shade", hp: 80, attack: 18, defense: 2, locations: ["derelict"], drops: ["Ancient Shard", "Alien Crystal"],
    role: "striker", evasion: { Physical: 0.9 }, moves: [
      { id: "spectral_touch", kind: "attack", label: "Spectral Touch", multiplier: 1.0, target: "weakest", weight: 3 },
      { id: "soul_rend", kind: "heavy", label: "Soul Rend", multiplier: 1.7, chargeRounds: 1, target: "player", weight: 1 }
    ] },
  { name: "Security Sentinel", hp: 90, attack: 15, defense: 8, locations: ["derelict"], drops: ["Circuit Board", "Quantum Chip"],
    role: "controller", moves: [
      { id: "stun_baton", kind: "attack", label: "Stun Baton", multiplier: 1.0, target: "player", weight: 3 },
      { id: "system_jam", kind: "debuff", label: "System Jam", target: "player", weight: 2,
        effect: { momentumDrain: 2, stripDefenseBoost: 10 } }
    ] },
  // Story-only: fought in scripted quest fights, never in random encounters (empty locations)
  { name: "Void Corsair Reaver", hp: 60, attack: 14, defense: 4, locations: [], drops: ["Scrap Metal", "Energy Cell"],
    role: "striker", surrender: true, moves: [
      { id: "cutlass_slash", kind: "attack", label: "Cutlass Slash", multiplier: 1.0, target: "player", weight: 3 },
      { id: "reckless_lunge", kind: "attack", label: "Reckless Lunge", multiplier: 1.4, target: "weakest", weight: 1 },
      { id: "boarding_rush", kind: "heavy", label: "Boarding Rush", multiplier: 2.2, chargeRounds: 1, target: "player", weight: 2 } // DRAFT name
    ] },
  // Tactical-combat group enemies: locations [] keeps them out of the old engine's random pool
  { name: "Repair Drone", hp: 40, attack: 8, defense: 3, locations: [], drops: ["Circuit Board", "Scrap Metal"],
    role: "support", moves: [
      { id: "repair", kind: "support", label: "Repair", target: "allyLowestHp", weight: 3,
        when: { allyHpBelow: 0.5 }, effect: { heal: 0.2 } },
      { id: "zap", kind: "attack", label: "Zap", multiplier: 0.6, target: "player", weight: 2 }
    ] },
  { name: "Corsair Gunner", hp: 50, attack: 14, defense: 3, locations: [], drops: ["Energy Cell", "Data Chip"],
    role: "striker", surrender: true, moves: [
      { id: "aimed_shot", kind: "attack", label: "Aimed Shot", multiplier: 1.2, target: "weakest", weight: 3 },
      { id: "burst", kind: "multi", label: "Burst Fire", hits: 3, multiplier: 0.45, target: "player", weight: 2 }
    ] },
  { name: "Corsair Medic", hp: 45, attack: 9, defense: 3, locations: [], drops: ["Nano Stimpack", "Bio-Gel"],
    role: "support", surrender: true, moves: [
      { id: "patch", kind: "support", label: "Patch Up", target: "allyLowestHp", weight: 3,
        when: { allyHpBelow: 0.5 }, effect: { heal: 0.2 } },
      { id: "pistol", kind: "attack", label: "Pistol", multiplier: 0.7, target: "player", weight: 2 }
    ] },
  { name: "Federation Patrol Cruiser", hp: 80, attack: 12, defense: 7, locations: [], drops: ["Circuit Board", "Quantum Chip"],
    role: "brute", moves: [
      { id: "point_defense", kind: "attack", label: "Point Defense", multiplier: 1.0, target: "player", weight: 3 },
      { id: "broadside", kind: "heavy", label: "Broadside", multiplier: 1.8, chargeRounds: 1, target: "player", weight: 1 }
    ] },
  { name: "Void Corsair Bounty Hunter", hp: 90, attack: 16, defense: 5, locations: [], drops: ["Bounty Hunter Emblem"],
    role: "striker", surrender: true, moves: [
      { id: "marked_shot", kind: "attack", label: "Marked Shot", multiplier: 1.2, target: "weakest", weight: 3 },
      { id: "rapid_fire", kind: "multi", label: "Rapid Fire", hits: 3, multiplier: 0.45, target: "player", weight: 2 }
    ] }
];

export const bosses = [
  {
    id: "boss_terra",
    name: "Overlord Xylar",
    role: "boss",
    cutscene: "first_boss_xylar",
    locations: ["terra_prime"],
    hp: 200, attack: 20, defense: 5,
    drops: ["Energy Cell", "Alien Crystal"],
    phases: [
      { threshold: 0.5, name: "Enraged", attackBuff: 10, defenseNerf: 2, msg: "Xylar goes into a frenzy, shedding its armor for raw power!" }
    ],
    moves: [
      { id: "overlord_strike", kind: "attack", label: "Overlord Strike", multiplier: 1.0, target: "player", weight: 3 },
      { id: "annihilation_beam", kind: "heavy", label: "Annihilation Beam", multiplier: 2.0, chargeRounds: 1, target: "player", weight: 1 }
    ]
  },
  {
    id: "boss_xylo",
    name: "The Great Sandworm",
    role: "boss",
    locations: ["xylo_delta"],
    hp: 300, attack: 15, defense: 10,
    drops: ["Sand Sample", "Ancient Shard"],
    phases: [
      { threshold: 0.5, name: "Burrowed", attackBuff: 5, defenseBuff: 5, defenseNerf: 0, msg: "The Sandworm burrows deep, increasing its defenses!" }
    ],
    moves: [
      { id: "tail_sweep", kind: "attack", label: "Tail Sweep", multiplier: 1.0, target: "player", weight: 3 },
      { id: "devour", kind: "heavy", label: "Devour", multiplier: 1.5, chargeRounds: 1, target: "player", weight: 1 }
    ]
  },
  {
    id: "boss_nebula",
    name: "Void Stalker Alpha",
    role: "boss",
    locations: ["nebula_outpost"],
    hp: 250, attack: 25, defense: 5,
    drops: ["Alien Alloy", "Data Chip"],
    phases: [
      { threshold: 0.5, name: "Cloaked", hiddenIntent: true, attackBuff: 15, defenseBuff: 0, defenseNerf: 0, msg: "The Alpha cloaks itself, striking from the shadows!" }
    ],
    moves: [
      { id: "shadow_rake", kind: "attack", label: "Shadow Rake", multiplier: 1.0, target: "weakest", weight: 3 },
      { id: "void_strike", kind: "heavy", label: "Void Strike", multiplier: 1.8, chargeRounds: 1, target: "player", weight: 1 }
    ]
  },
  {
    id: "boss_derelict",
    name: "Void Sentinel Alpha",
    role: "boss",
    locations: ["derelict"],
    hp: 260, attack: 22, defense: 7,
    drops: ["Quantum Shield Core Recipe", "Plasma Targeting HUD Recipe"],
    phases: [
      { threshold: 0.5, name: "Aura Discharged", attackBuff: 12, defenseBuff: 0, defenseNerf: 3, msg: "The Construct vents its outer plating, discharging crackling void energy!" }
    ],
    moves: [
      { id: "void_pulse", kind: "attack", label: "Void Pulse", multiplier: 1.0, target: "player", weight: 3 },
      { id: "gravitational_collapse", kind: "heavy", label: "Gravitational Collapse", multiplier: 1.8, chargeRounds: 1, target: "player", weight: 1 }
    ]
  }
];
