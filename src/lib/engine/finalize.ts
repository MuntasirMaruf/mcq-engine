import { and, asc, eq, lt } from "drizzle-orm";
import type { AppDb } from "@/db/client";
import { examSessions, questions, sessionItems } from "@/db/schema";
import {
    calculateSessionSummary,
    gradeQuestion,
    type GradeOutcome,
} from "./grader";
import { applyLiveExamStatsUpdates } from "./stats";

export type FinalizeSessionOptions = {
    targetStatus?: "completed" | "timed_out";
    nowMs?: number;
};

export type FinalizeSessionResult = {
    session: typeof examSessions.$inferSelect;
    alreadyFinalized: boolean;
};

export class SessionNotFoundError extends Error {
    constructor(sessionId: number) {
        super(`Session ${sessionId} not found.`);
        this.name = "SessionNotFoundError";
    }
}

export function finalizeSession(
    db: AppDb,
    sessionId: number,
    options: FinalizeSessionOptions = {}
): FinalizeSessionResult {
    const nowMs = options.nowMs ?? Date.now();

    return db.transaction((tx) => {
        const existing = tx
            .select()
            .from(examSessions)
            .where(eq(examSessions.id, sessionId))
            .get();

        if (!existing) {
            throw new SessionNotFoundError(sessionId);
        }

        // Idempotency guard: never re-grade or double-update question_stats
        if (existing.status !== "in_progress") {
            return { session: existing, alreadyFinalized: true };
        }

        const isExpired =
            existing.mode === "live_exam" &&
            existing.expiresAt !== null &&
            nowMs > existing.expiresAt;

        const finalStatus: "completed" | "timed_out" =
            options.targetStatus === "timed_out" || isExpired
                ? "timed_out"
                : "completed";

        const submittedAt =
            finalStatus === "timed_out" && existing.expiresAt !== null
                ? Math.min(nowMs, existing.expiresAt)
                : nowMs;

        const rows = tx
            .select({
                itemId: sessionItems.id,
                questionId: sessionItems.questionId,
                selectedKeysJson: sessionItems.selectedKeysJson,
                correctKeysJson: questions.correctKeysJson,
            })
            .from(sessionItems)
            .innerJoin(questions, eq(sessionItems.questionId, questions.id))
            .where(eq(sessionItems.sessionId, sessionId))
            .orderBy(asc(sessionItems.position))
            .all();

        const gradedOutcomes: Array<{
            itemId: number;
            questionId: number;
            outcome: GradeOutcome;
            marksAwarded: number;
        }> = [];

        for (const row of rows) {
            const selectedKeys = JSON.parse(row.selectedKeysJson) as string[];
            const correctKeys = JSON.parse(row.correctKeysJson) as string[];

            const result = gradeQuestion({
                selectedKeys,
                correctKeys,
                marksCorrect: existing.marksCorrect,
                negativePenalty: existing.negativePenalty,
            });

            tx.update(sessionItems)
                .set({
                    outcome: result.outcome,
                    marksAwarded: result.marksAwarded,
                })
                .where(eq(sessionItems.id, row.itemId))
                .run();

            gradedOutcomes.push({
                itemId: row.itemId,
                questionId: row.questionId,
                outcome: result.outcome,
                marksAwarded: result.marksAwarded,
            });
        }

        const summary = calculateSessionSummary(
            gradedOutcomes,
            existing.marksCorrect
        );

        // Practice mode is strictly isolated from Live Exam mistake memory
        if (existing.mode === "live_exam") {
            applyLiveExamStatsUpdates(tx, gradedOutcomes, submittedAt);
        }

        const updated = tx
            .update(examSessions)
            .set({
                status: finalStatus,
                submittedAt,
                totalCorrect: summary.totalCorrect,
                totalWrong: summary.totalWrong,
                totalSkipped: summary.totalSkipped,
                rawScore: summary.rawScore,
                maxScore: summary.maxScore,
                accuracyPct: summary.accuracyPct,
            })
            .where(eq(examSessions.id, sessionId))
            .returning()
            .get();

        return { session: updated, alreadyFinalized: false };
    });
}

export function finalizeIfExpired(
    db: AppDb,
    sessionId: number,
    nowMs = Date.now(),
    graceMs = 0
): { expired: boolean; session: typeof examSessions.$inferSelect } {
    const session = db
        .select()
        .from(examSessions)
        .where(eq(examSessions.id, sessionId))
        .get();

    if (!session) {
        throw new SessionNotFoundError(sessionId);
    }

    if (
        session.mode === "live_exam" &&
        session.status === "in_progress" &&
        session.expiresAt !== null &&
        nowMs > session.expiresAt + graceMs
    ) {
        const finalized = finalizeSession(db, sessionId, {
            targetStatus: "timed_out",
            nowMs,
        });
        return { expired: true, session: finalized.session };
    }

    return { expired: false, session };
}

export function finalizeAllExpiredLiveExams(
    db: AppDb,
    nowMs = Date.now()
): number {
    const expiredRows = db
        .select({ id: examSessions.id })
        .from(examSessions)
        .where(
            and(
                eq(examSessions.mode, "live_exam"),
                eq(examSessions.status, "in_progress"),
                lt(examSessions.expiresAt, nowMs)
            )
        )
        .all();

    let count = 0;
    for (const row of expiredRows) {
        const res = finalizeSession(db, row.id, {
            targetStatus: "timed_out",
            nowMs,
        });
        if (!res.alreadyFinalized) count++;
    }
    return count;
}