export type GradeOutcome = "correct" | "wrong" | "skipped";

export type GradeQuestionInput = {
    selectedKeys: string[];
    correctKeys: string[];
    marksCorrect: number;
    negativePenalty: number;
};

export type GradeQuestionResult = {
    outcome: GradeOutcome;
    marksAwarded: number;
    normalizedSelected: string[];
    normalizedCorrect: string[];
};

export type SessionScoreSummary = {
    totalCorrect: number;
    totalWrong: number;
    totalSkipped: number;
    rawScore: number;
    maxScore: number;
    accuracyPct: number;
};

export function normalizeKeys(keys: readonly string[]): string[] {
    const cleaned = keys
        .map((k) => k.trim().toUpperCase())
        .filter((k) => k.length > 0);
    return Array.from(new Set(cleaned)).sort();
}

function roundTo(value: number, decimals: number): number {
    const factor = 10 ** decimals;
    const rounded = Math.round(value * factor) / factor;
    return rounded === 0 ? 0 : rounded;
}

export function gradeQuestion(input: GradeQuestionInput): GradeQuestionResult {
    if (input.marksCorrect < 0 || !Number.isFinite(input.marksCorrect)) {
        throw new Error("marksCorrect must be a finite non-negative number.");
    }
    if (input.negativePenalty < 0 || !Number.isFinite(input.negativePenalty)) {
        throw new Error("negativePenalty must be a finite non-negative number.");
    }

    const normalizedSelected = normalizeKeys(input.selectedKeys);
    const normalizedCorrect = normalizeKeys(input.correctKeys);

    if (normalizedCorrect.length === 0) {
        throw new Error("correctKeys must contain at least one key.");
    }

    if (normalizedSelected.length === 0) {
        return {
            outcome: "skipped",
            marksAwarded: 0,
            normalizedSelected,
            normalizedCorrect,
        };
    }

    const isExactMatch =
        normalizedSelected.length === normalizedCorrect.length &&
        normalizedSelected.every((key, idx) => key === normalizedCorrect[idx]);

    if (isExactMatch) {
        return {
            outcome: "correct",
            marksAwarded: roundTo(input.marksCorrect, 4),
            normalizedSelected,
            normalizedCorrect,
        };
    }

    return {
        outcome: "wrong",
        marksAwarded:
            input.negativePenalty === 0 ? 0 : roundTo(-input.negativePenalty, 4),
        normalizedSelected,
        normalizedCorrect,
    };
}

export function calculateSessionSummary(
    results: ReadonlyArray<{ outcome: GradeOutcome; marksAwarded: number }>,
    marksCorrect: number
): SessionScoreSummary {
    let totalCorrect = 0;
    let totalWrong = 0;
    let totalSkipped = 0;
    let rawScoreSum = 0;

    for (const item of results) {
        if (item.outcome === "correct") totalCorrect++;
        else if (item.outcome === "wrong") totalWrong++;
        else totalSkipped++;

        rawScoreSum += item.marksAwarded;
    }

    const totalQuestions = results.length;
    const maxScore = roundTo(totalQuestions * marksCorrect, 4);
    const rawScore = roundTo(rawScoreSum, 4);
    const accuracyPct =
        totalQuestions > 0 ? roundTo((totalCorrect / totalQuestions) * 100, 2) : 0;

    return {
        totalCorrect,
        totalWrong,
        totalSkipped,
        rawScore,
        maxScore,
        accuracyPct,
    };
}