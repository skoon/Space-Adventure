/**
 * NPC reactive greetings. Keyed by NPC id; each entry is a variant list resolved
 * by resolveVariantText (first matching showIf wins). Pure data — no logic.
 */
export const npcReactions = {
    vance: [
        { showIf: { memoryFlag: 'vance_betrayed' },
          text: "You've got some nerve showing your face here." }
    ],
    nesta: [],
    thorne: []
};

/**
 * Quest lines that change with the player. Each is a dialog for resolveDialogText:
 * the first matching variant wins, otherwise `text`.
 * The Awakening: Rogues fight a Corsair scout, everyone else fights Xenobots.
 */
export const npcQuestLines = {
    vance: {
        awakeningOffer: {
            text: "Welcome to Terra Prime, Captain. I am Captain Vance of the Federation garrison. We've detected an anomalous signal radiating from the sector, but local Xenobot activity has jammed our communications. I need a capable freelancer to clear the sector and salvage scrap metal so my engineers can restore the comms array.",
            variants: [{ showIf: { role: 'Rogue' },
                text: "Welcome to Terra Prime, Captain. I am Captain Vance of the Federation garrison. We've detected an anomalous signal radiating from the sector, but a Void Corsair scout reached it first and has jammed our communications. I need a capable freelancer to deal with him and salvage scrap metal so my engineers can restore the comms array." }]
        },
        awakeningRunning: {
            text: "We need that comms array repaired, Captain. Have you neutralized the Xenobots and retrieved the scrap metal?",
            variants: [{ showIf: { role: 'Rogue' },
                text: "We need that comms array repaired, Captain. Have you dealt with the Corsair scout and retrieved the scrap metal?" }]
        },
        awakeningDone: {
            text: "Excellent work, Captain! The Xenobots have been cleared, and the scrap metal has allowed our engineers to restore the comms array. We've decoded the signal... it's a coordinates telemetry package to an ancient, sector-wide weapons cache left by the Precursors. This changes everything.",
            variants: [{ showIf: { role: 'Rogue' },
                text: "Excellent work, Captain! The Corsair scout is out of the way, and the scrap metal has allowed our engineers to restore the comms array. We've decoded the signal... it's a coordinates telemetry package to an ancient, sector-wide weapons cache left by the Precursors. This changes everything." }]
        }
    }
};
