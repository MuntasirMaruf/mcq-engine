import { eq } from "drizzle-orm";
import type { AppDb } from "@/db/client";
import { questionStats } from "@/db/schema";
import type { GradeOutcome } from "./grader";

export type DbTx = Parameters<Parameters<AppDb["transaction"]>[0]>[0];
export type DbOrTx = AppDb | DbTx;

export type QuestionStatsSnapshot = {
    examAttemptsCount: number;
    examCorrectCount: number;
    examWrongCount: number;
    examSkippedCount: number;
    consecutiveCorrect: number;
    mistakeWeight: number;
    lastExamAt: number | null;
};

const MAX_MISTAKE_WEIGHT = 10.0;

export function computeNextQuestionStats(
    current: QuestionStatsSnapshot,
    outcome: GradeOutcome,
    submittedAtMs: number
): QuestionStatsSnapshot {
    const nextAttempts = current.examAttemptsCount + 1;

    if (outcome === "wrong") {
        return {
            examAttemptsCount: nextAttempts,
            examCorrectCount: current.examCorrectCount,
            examWrongCount: current.examWrongCount + 1,
            examSkippedCount: current.examSkippedCount,
            consecutiveCorrect: 0,
            mistakeWeight: Math.min(MAX_MISTAKE_WEIGHT, current.mistakeWeight + 2.0),
            lastExamAt: submittedAtMs,
        };
    }

    if (outcome === "skipped") {
        return {
            examAttemptsCount: nextAttempts,
            examCorrectCount: current.examCorrectCount,
            examWrongCount: current.examWrongCount,
            examSkippedCount: current.examSkippedCount + 1,
            consecutiveCorrect: 0,
            mistakeWeight: Math.min(MAX_MISTAKE_WEIGHT, current.mistakeWeight + 1.0),
            lastExamAt: submittedAtMs,
        };
    }

    const nextConsecutive = current.consecutiveCorrect + 1;
    const nextWeight =
        nextConsecutive >= 2 ? 0.0 : current.mistakeWeight * 0.5;

    return {
        examAttemptsCount: nextAttempts,
        examCorrectCount: current.examCorrectCount + 1,
        examWrongCount: current.examWrongCount,
        examSkippedCount: current.examSkippedCount,
        consecutiveCorrect: nextConsecutive,
        mistakeWeight: nextWeight,
        lastExamAt: submittedAtMs,
    };
}

export function applyLiveExamStatsUpdates(
    tx: DbOrTx,
    outcomes: ReadonlyArray<{ questionId: number; outcome: GradeOutcome }>,
    submittedAtMs: number
): void {
    for (const item of outcomes) {
        tx.insert(questionStats)
            .values({ questionId: item.questionId })
            .onConflictDoNothing()
            .run();

        const current = tx
            .select()
            .from(questionStats)
            .where(eq(questionStats.questionId, item.questionId))
            .get();

        if (!current) {
            throw new Error(`Missing question_stats row for question ${item.questionId}`);
        }

        const next = computeNextQuestionStats(current, item.outcome, submittedAtMs);

        tx.update(questionStats)
            .set(next)
            .where(eq(questionStats.questionId, item.questionId))
            .run();
    }
}