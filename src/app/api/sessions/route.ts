import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/client";
import { examSessions, scoringPresets, sessionItems } from "@/db/schema";
import { finalizeAllExpiredLiveExams } from "@/lib/engine/finalize";
import { sampleSessionQuestions } from "@/lib/engine/sampler";

export const dynamic = "force-dynamic";

const CreateSessionSchema = z
    .object({
        mode: z.enum(["live_exam", "practice"]),
        presetId: z.number().int().positive(),
        targetQuestionCount: z.number().int().min(1).max(500),
        topicIds: z.array(z.number().int().positive()).optional(),
        durationMin: z.number().int().min(1).max(600).optional(),
        mistakeRatio: z.number().min(0).max(1).optional(),
    })
    .superRefine((val, ctx) => {
        if (val.mode === "live_exam" && val.durationMin === undefined) {
            ctx.addIssue({
                code: "custom",
                message: "durationMin is required for live_exam mode.",
            });
        }
    });

export async function GET(request: Request) {
    finalizeAllExpiredLiveExams(db);

    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("mode") ?? "all";
    const status = searchParams.get("status") ?? "all";
    const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
    const pageSize = Math.min(
        100,
        Math.max(1, Number(searchParams.get("pageSize") ?? "20") || 20)
    );

    const conditions: SQL[] = [];
    if (mode === "live_exam" || mode === "practice") {
        conditions.push(eq(examSessions.mode, mode));
    }
    if (
        status === "in_progress" ||
        status === "completed" ||
        status === "timed_out" ||
        status === "abandoned"
    ) {
        conditions.push(eq(examSessions.status, status));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const countRow = db
        .select({ total: sql<number>`count(*)` })
        .from(examSessions)
        .where(whereClause)
        .get();

    const total = countRow?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const sessions = db
        .select()
        .from(examSessions)
        .where(whereClause)
        .orderBy(desc(examSessions.startedAt), desc(examSessions.id))
        .limit(pageSize)
        .offset(offset)
        .all();

    return NextResponse.json({
        sessions,
        total,
        page: safePage,
        pageSize,
        totalPages,
    });
}

export async function POST(request: Request) {
    const rawBody = await request.json().catch(() => null);
    if (!rawBody) {
        return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = CreateSessionSchema.safeParse(rawBody);
    if (!parsed.success) {
        return NextResponse.json(
            { error: parsed.error.issues.map((i) => i.message).join("; ") },
            { status: 400 }
        );
    }

    const input = parsed.data;
    const nowMs = Date.now();

    finalizeAllExpiredLiveExams(db, nowMs);

    const preset = db
        .select()
        .from(scoringPresets)
        .where(eq(scoringPresets.id, input.presetId))
        .get();

    if (!preset) {
        return NextResponse.json(
            { error: `Scoring preset ${input.presetId} not found.` },
            { status: 404 }
        );
    }

    let sampled;
    try {
        sampled = sampleSessionQuestions(db, {
            targetCount: input.targetQuestionCount,
            topicIds: input.topicIds,
            mistakeRatio: input.mistakeRatio ?? 0.25,
            nowMs,
        });
    } catch (err) {
        return NextResponse.json(
            { error: err instanceof Error ? err.message : "Failed to sample questions." },
            { status: 400 }
        );
    }

    const durationSec =
        input.mode === "live_exam" ? (input.durationMin ?? 0) * 60 : null;
    const expiresAt =
        durationSec !== null ? nowMs + durationSec * 1000 : null;

    const created = db.transaction((tx) => {
        const session = tx
            .insert(examSessions)
            .values({
                mode: input.mode,
                status: "in_progress",
                presetName: preset.name,
                marksCorrect: preset.marksCorrect,
                negativePenalty: preset.negativePenalty,
                targetQuestionCount: input.targetQuestionCount,
                actualQuestionCount: sampled.length,
                durationSec,
                startedAt: nowMs,
                expiresAt,
            })
            .returning()
            .get();

        tx.insert(sessionItems)
            .values(
                sampled.map((item) => ({
                    sessionId: session.id,
                    questionId: item.questionId,
                    position: item.position,
                    sourceBucket: item.sourceBucket,
                    renderGroupId: item.renderGroupId,
                }))
            )
            .run();

        return session;
    });

    return NextResponse.json({ session: created }, { status: 201 });
}