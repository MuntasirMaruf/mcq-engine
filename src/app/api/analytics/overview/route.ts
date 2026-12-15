import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import {
    examSessions,
    questions,
    questionStats,
    sessionItems,
    topics,
} from "@/db/schema";
import { finalizeAllExpiredLiveExams } from "@/lib/engine/finalize";

export const dynamic = "force-dynamic";

export async function GET() {
    // Lazy crash recovery: finalize any Live Exams whose expiresAt has passed
    finalizeAllExpiredLiveExams(db);

    const bankStats = db
        .select({
            totalActiveQuestions: sql<number>`count(*)`,
            unseenCount: sql<number>`coalesce(sum(case when coalesce(${questionStats.examAttemptsCount}, 0) = 0 then 1 else 0 end), 0)`,
            activeMistakesCount: sql<number>`coalesce(sum(case when coalesce(${questionStats.mistakeWeight}, 0) > 0 then 1 else 0 end), 0)`,
        })
        .from(questions)
        .leftJoin(questionStats, eq(questions.id, questionStats.questionId))
        .where(eq(questions.isActive, 1))
        .get();

    const liveExamAgg = db
        .select({
            completedLiveExams: sql<number>`count(*)`,
            averageAccuracyPct: sql<number | null>`avg(${examSessions.accuracyPct})`,
        })
        .from(examSessions)
        .where(
            sql`${examSessions.mode} = 'live_exam' and ${examSessions.status} in ('completed', 'timed_out')`
        )
        .get();

    const inProgressRows = db
        .select({
            id: examSessions.id,
            mode: examSessions.mode,
            presetName: examSessions.presetName,
            actualQuestionCount: examSessions.actualQuestionCount,
            durationSec: examSessions.durationSec,
            startedAt: examSessions.startedAt,
            expiresAt: examSessions.expiresAt,
            answeredCount: sql<number>`coalesce(sum(case when ${sessionItems.selectedKeysJson} != '[]' then 1 else 0 end), 0)`,
        })
        .from(examSessions)
        .leftJoin(sessionItems, eq(examSessions.id, sessionItems.sessionId))
        .where(eq(examSessions.status, "in_progress"))
        .groupBy(examSessions.id)
        .orderBy(desc(examSessions.startedAt))
        .all();

    const recentSessions = db
        .select({
            id: examSessions.id,
            mode: examSessions.mode,
            status: examSessions.status,
            presetName: examSessions.presetName,
            actualQuestionCount: examSessions.actualQuestionCount,
            rawScore: examSessions.rawScore,
            maxScore: examSessions.maxScore,
            accuracyPct: examSessions.accuracyPct,
            submittedAt: examSessions.submittedAt,
        })
        .from(examSessions)
        .where(inArray(examSessions.status, ["completed", "timed_out"]))
        .orderBy(desc(examSessions.submittedAt), desc(examSessions.id))
        .limit(5)
        .all();

    const topicRows = db
        .select({
            id: topics.id,
            name: topics.name,
            totalQuestions: sql<number>`count(${questions.id})`,
            unseenCount: sql<number>`coalesce(sum(case when coalesce(${questionStats.examAttemptsCount}, 0) = 0 then 1 else 0 end), 0)`,
            mistakeCount: sql<number>`coalesce(sum(case when coalesce(${questionStats.mistakeWeight}, 0) > 0 then 1 else 0 end), 0)`,
            totalAttempts: sql<number>`coalesce(sum(${questionStats.examAttemptsCount}), 0)`,
            totalCorrect: sql<number>`coalesce(sum(${questionStats.examCorrectCount}), 0)`,
            totalWrong: sql<number>`coalesce(sum(${questionStats.examWrongCount}), 0)`,
        })
        .from(topics)
        .innerJoin(
            questions,
            sql`${questions.topicId} = ${topics.id} and ${questions.isActive} = 1`
        )
        .leftJoin(questionStats, eq(questions.id, questionStats.questionId))
        .groupBy(topics.id, topics.name)
        .orderBy(asc(topics.name))
        .all();

    const topicMastery = topicRows.map((row) => ({
        ...row,
        accuracyPct:
            row.totalAttempts > 0
                ? Math.round((row.totalCorrect / row.totalAttempts) * 1000) / 10
                : null,
    }));

    return NextResponse.json({
        kpis: {
            totalActiveQuestions: bankStats?.totalActiveQuestions ?? 0,
            unseenCount: bankStats?.unseenCount ?? 0,
            activeMistakesCount: bankStats?.activeMistakesCount ?? 0,
            completedLiveExams: liveExamAgg?.completedLiveExams ?? 0,
            averageAccuracyPct:
                liveExamAgg?.averageAccuracyPct !== null &&
                    liveExamAgg?.averageAccuracyPct !== undefined
                    ? Math.round(liveExamAgg.averageAccuracyPct * 10) / 10
                    : null,
        },
        activeSessions: inProgressRows,
        recentSessions,
        topics: topicMastery,
    });
}