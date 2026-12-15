import { and, eq, inArray, sql } from "drizzle-orm";
import type { AppDb } from "@/db/client";
import { questions, questionStats } from "@/db/schema";

export type SourceBucket =
    | "unseen_standalone"
    | "unseen_passage"
    | "mistake_review"
    | "random_fill";

export type SampledItem = {
    questionId: number;
    position: number;
    sourceBucket: SourceBucket;
    renderGroupId: string | null;
};

export type SamplerOptions = {
    targetCount: number;
    topicIds?: number[];
    mistakeRatio?: number;
    overflowTolerance?: number;
    nowMs?: number;
    rng?: () => number;
};

type CandidateRow = {
    questionId: number;
    topicId: number;
    passageId: number | null;
    passageOrder: number | null;
    examAttemptsCount: number;
    mistakeWeight: number;
    lastExamAt: number | null;
};

type SamplingUnit = Array<Omit<SampledItem, "position">>;

const MISTAKE_COOLDOWN_MS = 18 * 60 * 60 * 1000;

function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}

// Efraimidis-Spirakis weighted sampling without replacement:
// For weight > 0 and u in (0, 1], key = u^(1 / weight) gives selection
// probabilities proportional to weight when sorted descending.
function sampleWeightedWithoutReplacement(
    pool: CandidateRow[],
    count: number,
    rng: () => number
): CandidateRow[] {
    if (count <= 0 || pool.length === 0) return [];

    const keyed = pool.map((row) => {
        const u = Math.max(1e-12, Math.min(1, rng()));
        const key = Math.pow(u, 1 / row.mistakeWeight);
        return { row, key };
    });

    keyed.sort((a, b) => b.key - a.key);
    return keyed.slice(0, count).map((entry) => entry.row);
}

export function sampleSessionQuestions(
    db: AppDb,
    options: SamplerOptions
): SampledItem[] {
    const targetCount = Math.floor(options.targetCount);
    if (targetCount < 1) {
        throw new Error("targetCount must be at least 1.");
    }

    const mistakeRatio = options.mistakeRatio ?? 0.25;
    if (mistakeRatio < 0 || mistakeRatio > 1) {
        throw new Error("mistakeRatio must be between 0 and 1.");
    }

    const overflowTolerance = options.overflowTolerance ?? 2;
    const nowMs = options.nowMs ?? Date.now();
    const rng = options.rng ?? Math.random;

    const conditions = [eq(questions.isActive, 1)];
    if (options.topicIds && options.topicIds.length > 0) {
        conditions.push(inArray(questions.topicId, options.topicIds));
    }

    const candidates: CandidateRow[] = db
        .select({
            questionId: questions.id,
            topicId: questions.topicId,
            passageId: questions.passageId,
            passageOrder: questions.passageOrder,
            examAttemptsCount: sql<number>`coalesce(${questionStats.examAttemptsCount}, 0)`,
            mistakeWeight: sql<number>`coalesce(${questionStats.mistakeWeight}, 0)`,
            lastExamAt: questionStats.lastExamAt,
        })
        .from(questions)
        .leftJoin(questionStats, eq(questions.id, questionStats.questionId))
        .where(and(...conditions))
        .all();

    if (candidates.length === 0) {
        throw new Error("No active questions match the selected filters.");
    }

    const pickedIds = new Set<number>();
    const chosenUnits: SamplingUnit[] = [];
    let totalPicked = 0;

    // --- Bucket 1: Weighted Mistake Pool (solo review units) ---
    const mistakeTarget = Math.floor(targetCount * mistakeRatio);
    if (mistakeTarget > 0) {
        const allMistakes = candidates.filter((c) => c.mistakeWeight > 0);
        const cooldownCutoff = nowMs - MISTAKE_COOLDOWN_MS;

        const freshMistakes = allMistakes.filter(
            (c) => c.lastExamAt === null || c.lastExamAt <= cooldownCutoff
        );
        const recentMistakes = allMistakes.filter(
            (c) => c.lastExamAt !== null && c.lastExamAt > cooldownCutoff
        );

        const pickedFromFresh = sampleWeightedWithoutReplacement(
            freshMistakes,
            mistakeTarget,
            rng
        );

        const remainingMistakeSlots = mistakeTarget - pickedFromFresh.length;
        const pickedFromRecent =
            remainingMistakeSlots > 0
                ? sampleWeightedWithoutReplacement(
                    recentMistakes,
                    remainingMistakeSlots,
                    rng
                )
                : [];

        for (const row of [...pickedFromFresh, ...pickedFromRecent]) {
            pickedIds.add(row.questionId);
            chosenUnits.push([
                {
                    questionId: row.questionId,
                    sourceBucket: "mistake_review",
                    renderGroupId: null,
                },
            ]);
            totalPicked++;
        }
    }

    // --- Bucket 2: Unseen Pool (standalone + atomic passage units) ---
    if (totalPicked < targetCount) {
        const unseenCandidates = candidates.filter(
            (c) => c.examAttemptsCount === 0 && !pickedIds.has(c.questionId)
        );

        const unseenUnits: SamplingUnit[] = [];
        const passageMap = new Map<number, CandidateRow[]>();

        for (const row of unseenCandidates) {
            if (row.passageId === null) {
                unseenUnits.push([
                    {
                        questionId: row.questionId,
                        sourceBucket: "unseen_standalone",
                        renderGroupId: null,
                    },
                ]);
            } else {
                const group = passageMap.get(row.passageId) ?? [];
                group.push(row);
                passageMap.set(row.passageId, group);
            }
        }

        for (const [passageId, group] of passageMap.entries()) {
            group.sort((a, b) => {
                const orderDiff = (a.passageOrder ?? 0) - (b.passageOrder ?? 0);
                return orderDiff !== 0 ? orderDiff : a.questionId - b.questionId;
            });
            unseenUnits.push(
                group.map((row) => ({
                    questionId: row.questionId,
                    sourceBucket: "unseen_passage",
                    renderGroupId: `p_${passageId}`,
                }))
            );
        }

        shuffleInPlace(unseenUnits, rng);

        for (const unit of unseenUnits) {
            if (totalPicked >= targetCount) break;
            if (totalPicked + unit.length <= targetCount + overflowTolerance) {
                for (const item of unit) {
                    pickedIds.add(item.questionId);
                }
                chosenUnits.push(unit);
                totalPicked += unit.length;
            }
        }
    }

    // --- Bucket 3: Bank-Exhaustion Fallback (oldest last_exam_at first) ---
    if (totalPicked < targetCount) {
        const shortfall = targetCount - totalPicked;
        const fallbackPool = candidates
            .filter((c) => !pickedIds.has(c.questionId))
            .map((c) => ({ row: c, tieBreaker: rng() }));

        fallbackPool.sort((a, b) => {
            const timeA = a.row.lastExamAt ?? 0;
            const timeB = b.row.lastExamAt ?? 0;
            if (timeA !== timeB) return timeA - timeB;
            return a.tieBreaker - b.tieBreaker;
        });

        for (const entry of fallbackPool.slice(0, shortfall)) {
            pickedIds.add(entry.row.questionId);
            chosenUnits.push([
                {
                    questionId: entry.row.questionId,
                    sourceBucket: "random_fill",
                    renderGroupId: null,
                },
            ]);
            totalPicked++;
        }
    }

    // Shuffle at the unit level so atomic passage blocks stay contiguous
    // and internally ordered by passage_order ASC.
    shuffleInPlace(chosenUnits, rng);

    const flattened = chosenUnits.flat();
    return flattened.map((item, idx) => ({
        ...item,
        position: idx + 1,
    }));
}