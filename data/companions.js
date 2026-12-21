export const COMPANIONS = {
    vance: {
        id: "vance",
        combat: { hp: [70, 90, 110], defense: [6, 8, 10], attack: [10, 13, 16], behavior: 'guard', abilities: ['taunt', 'shield', 'strike'] },
        name: "Vance",
        role: "Cyborg Scrapper",
        avatar: "🦾",
        abilityName: "Shield Generator",
        abilityDesc: "Fights beside you as a guard: taunts enemies lining up a big hit on you, shields you (+5 DEF for 2 rounds, more at higher levels) or attacks.",
        preferredGifts: ["Data Chip", "Scrap Metal"],
        alliedFaction: "federation",
        cabin: {
            title: "Vance's Heavy Scrap Workshop",
            desc: "The room is littered with copper wiring, half- dismantled weapon chassis, and a heavy scent of hydraulic oil. A makeshift workbench dominates the corner."
        },
        dialogues: {
            recruit: "Need a hand? The name's Vance. I can watch your back in combat. For 200 credits, I'm in.",
            recruitCost: 200,
            greetings: [
                "System status nominal. What's the plan?",
                "Ready to scrap some metal.",
                "My cybernetics are fully charged and ready."
            ],
            trustUp: "Not bad, Captain. I'm starting to like this crew.",
            maxTrust: "I've served on a lot of ships, but this feels like home. Let's conquer the stars."
        },
        // Combat log lines: saved/downed replace the generic line; heavy/support fire once per fight on that intent.
        callouts: {
            saved: "Good cover, Captain. I owe you one.", // DRAFT
            heavy: "Big one winding up! Brace, or break it first!", // DRAFT
            support: "They've got a fixer. Scrap it first.", // DRAFT
            downed: "Plating's gone... I'm down! Keep fighting!" // DRAFT
        }
    },
    lyra: {
        id: "lyra",
        combat: { hp: [55, 70, 85], defense: [3, 4, 5], attack: [7, 9, 11], behavior: 'medic', abilities: ['heal', 'cleanse', 'strike'] },
        name: "Dr. Lyra",
        role: "Android Medic",
        avatar: "🔬",
        abilityName: "Nano-Heal",
        abilityDesc: "Fights beside you as a medic: heals whoever drops below 60% HP (+25 HP, more at higher levels), cleanses ailments or attacks.",
        preferredGifts: ["Bio-Gel", "Nanites"],
        alliedFaction: "syndicate",
        cabin: {
            title: "Dr. Lyra's Clinical Lab",
            desc: "Sterile and impeccably clean. Fluorescent tubes illuminate shelves of bio-gels, a neat surgical cot, and a terminal displaying DNA sequence graphs."
        },
        dialogues: {
            recruit: "Salutations. I am Dr. Lyra. I specialize in trauma medicine. I would like to join your mission for a research fee of 250 credits.",
            recruitCost: 250,
            greetings: [
                "Analyzing biological signatures. You are in optimal health.",
                "Medical systems active. Ready to heal.",
                "How can I assist your scientific endeavors today?"
            ],
            trustUp: "My trust subroutines have increased in value. Thank you.",
            maxTrust: "You have shown exceptional leadership. My loyalty is mathematically absolute."
        },
        callouts: {
            saved: "Intervention logged. Thank you.", // DRAFT
            heavy: "Energy spike detected. A heavy strike is imminent.", // DRAFT
            support: "One unit is repairing the others. Prioritize it.", // DRAFT
            downed: "Critical damage. Entering standby..." // DRAFT
        },
        interjections: [
            { showIf: { flag: 'killed_queen' },
              text: "That life was a data point we can never recover." }
        ]
    },
    apex: {
        id: "apex",
        combat: { hp: [60, 75, 90], defense: [4, 5, 6], attack: [12, 15, 18], behavior: 'striker', abilities: ['precision_shot', 'strike'] },
        name: "Apex",
        role: "Human Smuggler",
        avatar: "🔫",
        abilityName: "Precision Shot",
        abilityDesc: "Fights beside you as a striker: Precision Shot deals 20 damage that ignores defense (more at higher levels), aimed at enemy support units first, then the weakest.",
        preferredGifts: ["Alien Crystal", "Quantum Chip"],
        alliedFaction: "corsairs",
        cabin: {
            title: "Apex's Smuggler Holdout",
            desc: "Draped in dim amber lights. A Sabacc table sits in the center with holograms of playing cards. Crates of unlabeled contraband are piled against the wall."
        },
        dialogues: {
            recruit: "Hey there. Name's Apex. Best shot this side of the sector. I need to get off this rock. How about 150 credits and I join your crew?",
            recruitCost: 150,
            greetings: [
                "Keep your eyes open, danger's everywhere.",
                "Got any targets for me?",
                "Let's make some credits."
            ],
            trustUp: "Ha! You're alright, boss. Let's keep this streak going.",
            maxTrust: "I'd follow you into a black hole. You've got real grit."
        },
        callouts: {
            saved: "Ha! Thanks, boss. Drinks are on me.", // DRAFT
            heavy: "That one's winding up something nasty. Don't stand there.", // DRAFT
            support: "Someone's patching them up. Take that one out first.", // DRAFT
            downed: "I'm hit... I'm out, boss!" // DRAFT
        }
    }
};
