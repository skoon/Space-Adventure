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
        },
        // By the faction that got the telemetry
        crisisDone: {
            federation: "The telemetry checks out, Captain. Command is already tracing the signal to the weapons cache, and they know whose work it was. The Federation stands by the people who stand by it. Your pay is through; come and see me when you're ready for the next assignment.",
            corsairs: "That telemetry is in Corsair hands, Captain, and I know who sold it to them. You secured the probe, so I'll close the contract as agreed. Don't expect another from me. If it's work you want, Envoy Nesta keeps her door open at the Smuggler's Den on Xylo Delta.",
            syndicate: "So Dr. Thorne got to the telemetry first, with your help. You secured the probe, so I'll close the contract as agreed. Don't expect another from me. You'll find the doctor at the Singularity Lab on Norkon Outpost."
        },
        beforeSummit: "I have nothing more for you today, Captain. Stay safe out there, and keep our trade routes clear."
    },
    mercer: {
        gambleDone: {
            text: "Hot diggity! You actually got that Plasma Core! The power grid in my workshop is humming. Here's your credits, spacer. Pleasure doing business!",
            variants: [
                { showIf: { flag: 'sparky_reported' },
                  text: "Federation inspectors went through my yard this morning, spacer. Funny how they knew which crates to open. Captain Vance sends you their thanks. No core, no deal, and no more favors from me. We're square." },
                { showIf: { flag: 'sparky_core_to_vance' },
                  text: "So the core went to Captain Vance, huh? Word travels fast in a salvage yard. I'd have paid you better, spacer. Ah, well. That's this deal done." }
            ]
        }
    },
    thorne: {
        contractOffer: {
            text: "Ah, our new collaborator. Welcome to the Syndicate Singularity Lab. The telemetry data you decrypted has allowed us to finalize designs for our experimental reactor. However, we require quantum chips to stabilize the singularity core. Will you contract with us to retrieve them?",
            variants: [{ showIf: { role: 'Scientist' },
                text: "Ah, our scientific collaborator. Welcome to the Syndicate Singularity Lab. The telemetry data you decrypted has allowed us to finalize designs for our experimental reactor. However, we require quantum chips to stabilize the singularity core. Will you contract with us to retrieve them?" }]
        }
    },
    delegates: {
        summitDone: "The assembly has heard you, Captain, and the vote is counted. Put your name to the treaty and this summit is closed."
    }
};
