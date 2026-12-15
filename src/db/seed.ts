import { db } from "./client";
import { scoringPresets } from "./schema";

const DEFAULT_PRESETS = [
    {
        name: "Standard (+1 / 0)",
        marksCorrect: 1.0,
        negativePenalty: 0.0,
        isDefault: 1,
    },
    {
        name: "Moderate (+1 / -0.25)",
        marksCorrect: 1.0,
        negativePenalty: 0.25,
        isDefault: 0,
    },
    {
        name: "Strict (+1 / -0.50)",
        marksCorrect: 1.0,
        negativePenalty: 0.5,
        isDefault: 0,
    },
] as const;

function main() {
    db.transaction((tx) => {
        for (const preset of DEFAULT_PRESETS) {
            tx.insert(scoringPresets)
                .values(preset)
                .onConflictDoUpdate({
                    target: scoringPresets.name,
                    set: {
                        marksCorrect: preset.marksCorrect,
                        negativePenalty: preset.negativePenalty,
                        isDefault: preset.isDefault,
                    },
                })
                .run();
        }
    });

    console.log(`Seeded ${DEFAULT_PRESETS.length} scoring presets.`);
}

main();