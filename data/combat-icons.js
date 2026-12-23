/**
 * Art for the combat buttons, keyed by action id. A button without its own entry falls back to its kind's
 * ('order', 'environment'), then to the action's emoji.
 * Each icon is up to three SVG path layers on a 48x48 grid, drawn in this order:
 * soft (faded shape), fill (solid shape; overlapping shapes cut holes), line (stroke).
 */
export const combatIcons = {
    // Basics
    attack: {
        soft: "M5 9 C24 10 38 24 40 44 C32 28 20 17 5 9Z",
        fill: "M43 5 L41 15 L22 34 L14 26 L33 7Z M10 24 L24 38 L21 41 L7 27Z M12 34 L14 36 L8 43 L5 40Z"
    },
    block: {
        soft: "M24 4 L41 10 V23 C41 33 34 40 24 44Z",
        fill: "M24 4 L7 10 V23 C7 33 14 40 24 44Z",
        line: "M24 4 L41 10 V23 C41 33 34 40 24 44 C14 40 7 33 7 23 V10Z"
    },
    dodge: {
        soft: "M3 10 H18 V13 H3Z M1 18 H12 V21 H1Z M3 40 H15 V43 H3Z",
        fill: "M34 4 A5 5 0 1 1 33.9 4Z",
        line: "M27 17 L22 28 L30 34 L27 44 M22 28 L16 35 L7 34 M27 17 L34 24 L42 21 M27 17 L18 17 L13 24"
    },

    // Warrior
    sunder: {
        soft: "M28 4 L42 12 V34 L27 45 L32 33 L25 25 L31 16Z",
        fill: "M21 4 L6 12 V34 L20 45 L24 33 L17 25 L23 16Z"
    },
    power_strike: {
        soft: "M22 1 H26 V8 H22Z M8 3 L14 9 L11 11 L5 5Z M40 3 L34 9 L37 11 L43 5Z",
        fill: "M9 15 Q9 12 12 12 Q15.5 12 15.5 15 V26 H9Z M17 14 Q17 11 20 11 Q23.500 11 23.5 14 V26 H17Z M25 14 Q25 11 28 11 Q31.500 11 31.5 14 V26 H25Z M33 15 Q33 12 36 12 Q39.500 12 39.5 15 V33 L34 40 V46 H15 V40 L9 34 V28 H28 V33 H33Z"
    },
    whirlwind: {
        soft: "M2 14 H7 V18 H2Z M40 23 H46 V27 H40Z M12 32 H18 V36 H12Z",
        fill: "M4 3 H45 L42 9 H8Z M11 13 H41 L37 19 H15Z M18 23 H36 L32 29 H21Z M23 33 H33 L30 38 H25Z M26 41 H31 L25 47Z"
    },
    shield_wall: {
        soft: "M13 6 L2 10 V24 C2 32 6 37 13 40 L10 28 V13 L15 11Z M35 6 L46 10 V24 C46 32 42 37 35 40 L38 28 V13 L33 11Z",
        fill: "M24 7 L35 12 V25 C35 34 31 39 24 43 C17 39 13 34 13 25 V12Z"
    },
    overdrive_strikes: {
        soft: "M44 6 Q42 30 26 45 Q32 26 44 6Z",
        fill: "M21 3 Q20 26 3 41 Q9 22 21 3Z M33 3 Q31 29 14 45 Q20 25 33 3Z"
    },

    // Rogue
    mark: {
        soft: "M24 13 A11 11 0 1 1 23.900 13Z",
        fill: "M24 18 L30 24 L24 30 L18 24Z",
        line: "M24 9 A15 15 0 1 1 23.900 9 M24 2 V13 M24 35 V46 M2 24 H13 M35 24 H46"
    },
    assassinate: {
        soft: "M24 45 V22 H31Z M6 30 L14 33 L13 36 L5 33Z M42 30 L34 33 L35 36 L43 33Z M9 43 L15 39 L17 41 L11 45Z M39 43 L33 39 L31 41 L37 45Z",
        fill: "M24 45 V22 H17Z M10 16 H38 V21 H10Z M21 6 H27 V15 H21Z M24 1 A3 3 0 1 1 23.900 1Z"
    },
    shadow_strike: {
        soft: "M29 3 A21 21 0 1 0 45 31 A18 18 0 0 1 29 3Z",
        fill: "M46 4 L39 18 L19 38 L13 32 L33 12Z M9 30 L21 42 L18 45 L6 33Z"
    },
    smoke_bomb: {
        soft: "M8 40 A7 7 0 0 1 6 27 A8 8 0 0 1 16 19 L30 40Z",
        fill: "M16 40 A8.500 8.500 0 0 1 14 23 A10 10 0 0 1 32 17 A9 9 0 0 1 42 30 A6 6 0 0 1 39 40Z",
        line: "M18 11 C22 11 22 5 18 5 M30 9 C34 9 34 3 30 3"
    },

    // Scientist
    stasis: {
        soft: "M13 10 H35 C35 19 28 21 27 24 C28 27 35 29 35 38 H13 C13 29 20 27 21 24 C20 21 13 19 13 10Z",
        fill: "M9 3 H39 V9 H9Z M9 39 H39 V45 H9Z M18 14 H30 L24 22Z M17 38 C18 32 24 29 24 29 C24 29 30 32 31 38Z"
    },
    shield_boost: {
        soft: "M24 3 L42 9 V23 C42 34 35 41 24 45 C13 41 6 34 6 23 V9Z",
        fill: "M24 10 L35 20 V27 L24 17 L13 27 V20Z M24 23 L35 33 V37 L31 39 L24 32 L17 39 L13 37 V33Z",
        line: "M24 3 L42 9 V23 C42 34 35 41 24 45 C13 41 6 34 6 23 V9Z"
    },
    overload: {
        soft: "M24 5 A19 19 0 1 1 23.900 5Z M24 10 A14 14 0 1 0 24.100 10Z",
        fill: "M29 1 L10 27 H21 L18 47 L39 19 H27Z"
    },
    nanite_repair: {
        soft: "M4 4 H12 V12 H4Z M36 4 H44 V12 H36Z M4 36 H12 V44 H4Z M36 36 H44 V44 H36Z",
        fill: "M18 6 H30 V18 H42 V30 H30 V42 H18 V30 H6 V18 H18Z"
    },
    acid_spray: {
        soft: "M37 2 C37 2 44 12 44 17 A7 7 0 0 1 30 17 C30 12 37 2 37 2Z M39 30 C39 30 43 36 43 39 A4 4 0 0 1 35 39 C35 36 39 30 39 30Z",
        fill: "M18 8 C18 8 32 25 32 33 A13 13 0 0 1 4 33 C4 25 18 8 18 8Z M10 32 C10 38 14 41 19 41 V38 C16 38 13 36 13 32Z"
    },
    system_override: {
        soft: "M11 11 H37 V37 H11Z",
        fill: "M16 3 H19 V9 H16Z M22.500 3 H25.500 V9 H22.500Z M29 3 H32 V9 H29Z M16 39 H19 V45 H16Z M22.500 39 H25.500 V45 H22.500Z M29 39 H32 V45 H29Z M3 16 H9 V19 H3Z M3 22.500 H9 V25.500 H3Z M3 29 H9 V32 H3Z M39 16 H45 V19 H39Z M39 22.500 H45 V25.500 H39Z M39 29 H45 V32 H39Z",
        line: "M11 11 H37 V37 H11Z M24 16 V24 M19 19 A7 7 0 1 0 29 19"
    },

    // Stances
    "stance:Vanguard": {
        soft: "M24 2 C28 2 31 4 33 7 H15 C17 4 20 2 24 2Z",
        fill: "M24 6 C36 6 41 14 41 23 V35 L31 45 V32 L36 25 H27 V45 H21 V25 H12 L17 32 V45 L7 35 V23 C7 14 12 6 24 6Z"
    },
    "stance:Berserker": {
        soft: "M26 2 C28 12 41 18 41 31 A17 17 0 0 1 7 31 C7 22 14 19 15 10 C20 13 21 17 21 21 C26 16 28 10 26 2Z",
        fill: "M25 21 C26 28 33 30 33 37 A9 9 0 0 1 15 37 C15 31 23 29 25 21Z"
    },
    "stance:Shadow": {
        soft: "M24 3 C35 8 39 18 39 28 L45 45 H3 L9 28 C9 18 13 8 24 3Z",
        fill: "M14 23 L22 27 L20 30 L15 28Z M34 23 L26 27 L28 30 L33 28Z",
        line: "M24 3 C35 8 39 18 39 28 L45 45 H3 L9 28 C9 18 13 8 24 3Z"
    },
    "stance:Skirmisher": {
        soft: "M42 4 L40 14 L17 37 L11 31 L34 8Z M8 29 L19 40 L16 43 L5 32Z",
        fill: "M6 4 L8 14 L31 37 L37 31 L14 8Z M40 29 L29 40 L32 43 L43 32Z"
    },
    "stance:Support Overclock": {
        soft: "M34 34 H39 V29 H43 V34 H48 V38 H43 V43 H39 V38 H34Z",
        fill: "M36 12 L26 29 A4.500 4.500 0 1 1 20 25Z",
        line: "M8 39 A19 19 0 0 1 5 28 A19 19 0 0 1 42 23 M10 28 H5 M24 14 V9"
    },
    "stance:Disruption": {
        soft: "M24 3 A21 21 0 1 1 23.900 3Z M24 8 A16 16 0 1 0 24.100 8Z",
        line: "M2 24 H12 L17 11 L24 38 L31 11 L36 24 H46"
    },

    // Items
    item: {
        soft: "M12 20 C12 12 17 8 24 8 C31 8 36 12 36 20 V44 H12Z M6 26 H10 V40 H6Z M38 26 H42 V40 H38Z",
        fill: "M15 28 H33 V41 H15Z M22 28 V33 H26 V28Z",
        line: "M12 20 C12 12 17 8 24 8 C31 8 36 12 36 20 V44 H12Z M19 8 V4 H29 V8 M12 21 H36"
    },
    "item:ally": {
        soft: "M5 14 H43 V41 H5Z",
        fill: "M20 18 H28 V24 H34 V31 H28 V37 H20 V31 H14 V24 H20Z",
        line: "M5 14 H43 V41 H5Z M17 14 V7 H31 V14"
    },
    "item:enemy": {
        soft: "M36 2 L38 7 L43 6 L40 10 L44 14 L38 13 L36 18 L34 13 L29 13 L33 10 L30 5 L35 7Z",
        fill: "M20 17 A14 14 0 1 1 19.900 17Z M10 31 C10 37 14 41 20 41 V38 C16 38 13 35 13 31Z M15 11 H25 V16 H15Z",
        line: "M23 11 C24 7 28 8 32 11"
    },

    // Companion orders
    order: {
        fill: "M4 18 H13 L33 7 V39 L13 28 H4Z M13 30 H20 L24 43 H17Z",
        line: "M38 17 A8 8 0 0 1 38 29 M41 11 A15 15 0 0 1 41 35"
    },
    "order:strike": {
        soft: "M5 9 C24 10 38 24 40 44 C32 28 20 17 5 9Z",
        fill: "M43 5 L41 15 L22 34 L14 26 L33 7Z M10 24 L24 38 L21 41 L7 27Z"
    },
    "order:precision_shot": {
        fill: "M24 19 A5 5 0 1 1 23.900 19Z",
        line: "M24 9 A15 15 0 1 1 23.900 9 M24 2 V13 M24 35 V46 M2 24 H13 M35 24 H46"
    },
    "order:taunt": {
        soft: "M4 5 H44 V34 H26 L14 45 V34 H4Z",
        fill: "M21 10 H27 L26 23 H22Z M24 25 A3 3 0 1 1 23.900 25Z",
        line: "M4 5 H44 V34 H26 L14 45 V34 H4Z"
    },
    "order:heal": {
        fill: "M18 6 H30 V18 H42 V30 H30 V42 H18 V30 H6 V18 H18Z"
    },
    "order:cleanse": {
        soft: "M24 2 C24 2 40 22 40 30 A16 16 0 0 1 8 30 C8 22 24 2 24 2Z",
        fill: "M24 17 L27 27 L37 30 L27 33 L24 43 L21 33 L11 30 L21 27Z"
    },
    "order:shield": {
        soft: "M24 4 L41 10 V23 C41 33 34 40 24 44Z",
        fill: "M24 4 L7 10 V23 C7 33 14 40 24 44Z",
        line: "M24 4 L41 10 V23 C41 33 34 40 24 44 C14 40 7 33 7 23 V10Z"
    },

    // Using the surroundings
    environment: {
        soft: "M24 4 L46 43 H2Z",
        fill: "M21 17 H27 L26 31 H22Z M24 33 A3 3 0 1 1 23.900 33Z",
        line: "M24 4 L46 43 H2Z"
    },
    "env:drop_crane": {
        soft: "M4 3 H44 V9 H4Z",
        fill: "M18 9 H30 V17 H18Z",
        line: "M24 17 V25 C32 26 34 37 26 41 C19 44 13 39 14 33"
    },
    "env:overload_terminal": {
        soft: "M3 5 H45 V35 H3Z",
        fill: "M27 8 L15 22 H23 L20 33 L33 18 H25Z M15 41 H33 V45 H15Z",
        line: "M3 5 H45 V35 H3Z M24 35 V41"
    },
    "env:vent_coolant": {
        fill: "M24 20 L28 24 L24 28 L20 24Z",
        line: "M24 3 V45 M6 13 L42 35 M42 13 L6 35 M18 5 L24 11 L30 5 M18 43 L24 37 L30 43 M5 21 L12 17 L10 9 M43 27 L36 31 L38 39 M43 21 L36 17 L38 9 M5 27 L12 31 L10 39"
    },
    "env:flood_coolant": {
        soft: "M2 29 C8 24 12 24 17 29 C22 34 26 34 31 29 C36 24 40 24 46 29 V45 H2Z",
        fill: "M24 2 C24 2 33 12 33 17 A9 9 0 0 1 15 17 C15 12 24 2 24 2Z",
        line: "M2 36 C8 31 12 31 17 36 C22 41 26 41 31 36 C36 31 40 31 46 36"
    },

    // End of turn and choices
    end: {
        soft: "M4 8 L20 24 L4 40Z",
        fill: "M18 8 L34 24 L18 40Z M37 8 H43 V40 H37Z"
    },
    "choice:spare": {
        fill: "M24 43 C10 32 4 25 4 16 A10 10 0 0 1 24 13 A10 10 0 0 1 44 16 C44 25 38 32 24 43Z"
    },
    "choice:execute": {
        fill: "M24 3 C36 3 43 11 43 21 C43 28 39 31 37 33 V39 H31 V44 H27 V39 H21 V44 H17 V39 H11 V33 C9 31 5 28 5 21 C5 11 12 3 24 3Z M16 17 A5 5 0 1 0 16.100 17Z M32 17 A5 5 0 1 0 32.100 17Z M24 27 L21 33 H27Z"
    },
    "choice:interrogate": {
        soft: "M4 5 H44 V34 H26 L14 45 V34 H4Z",
        fill: "M22 26 H26 V30 H22Z",
        line: "M4 5 H44 V34 H26 L14 45 V34 H4Z M18 15 C18 9 30 9 30 15 C30 19 24 19 24 23"
    },
    "choice:accept": {
        fill: "M6 25 L13 18 L20 26 L36 8 L43 15 L20 40Z"
    },
    "choice:decline": {
        fill: "M12 5 L24 17 L36 5 L43 12 L31 24 L43 36 L36 43 L24 31 L12 43 L5 36 L17 24 L5 12Z"
    }
};
