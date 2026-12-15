import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/client";
import { examSessions, questions, sessionItems } from "@/db/schema";
import { gradeQuestion, normalizeKeys } from "@/lib/engine/grader";

export const dynamic = "force-dynamic";

type RouteContext = {
    params: Promise<{ id: string; itemId: string }>;
};

const CheckItemSchema = z
    .object({
        selectedKeys: z.array(z.string()).optional(),
    })
    .optional();

function parsePositiveInt(raw: string): number | null {
    const num = Number(raw);
    return Number.isInteger(num) && num > 0 ? num : null;
}

export async function POST(request: Request, context: RouteContext) {
    const { id, itemId: rawItemId } = await context.params;
    const sessionId = parsePositiveInt(id);
    const itemId = parsePositiveInt(rawItemId);
    if (!sessionId || !itemId) {
        return NextResponse.json(
            { error: "Invalid session or item id." },
            { status: 400 }
        );
    }

    const rawBody = await request.json().catch(() => ({}));
    const parsedBody = CheckItemSchema.safeParse(rawBody);
    if (!parsedBody.success) {
        return NextResponse.json(
            { error: parsedBody.error.issues.map((i) => i.message).join("; ") },
            { status: 400 }
        );
    }

    const session = db
        .select()
        .from(examSessions)
        .where(eq(examSessions.id, sessionId))
        .get();

    if (!session) {
        return NextResponse.json({ error: "Session not found." }, { status: 404 });
    }

    if (session.mode !== "practice") {
        return NextResponse.json(
            { error: "Instant check is only available in Practice mode." },
            { status: 403 }
        );
    }

    if (session.status !== "in_progress") {
        return NextResponse.json(
            { error: "Session is already finalized." },
            { status: 409 }
        );
    }

    const row = db
        .select({
            id: sessionItems.id,
            selectedKeysJson: sessionItems.selectedKeysJson,
            isRevealed: sessionItems.isRevealed,
            outcome: sessionItems.outcome,
            marksAwarded: sessionItems.marksAwarded,
            questionType: questions.questionType,
            optionsJson: questions.optionsJson,
            correctKeysJson: questions.correctKeysJson,
            explanation: questions.explanation,
        })
        .from(sessionItems)
        .innerJoin(questions, eq(sessionItems.questionId, questions.id))
        .where(
            and(eq(sessionItems.id, itemId), eq(sessionItems.sessionId, sessionId))
        )
        .get();

    if (!row) {
        return NextResponse.json(
            { error: "Session item not found." },
            { status: 404 }
        );
    }

    const correctKeys = JSON.parse(row.correctKeysJson) as string[];

    if (row.isRevealed === 1) {
        return NextResponse.json({
            itemId: row.id,
            isRevealed: true,
            selectedKeys: JSON.parse(row.selectedKeysJson) as string[],
            outcome: row.outcome,
            marksAwarded: row.marksAwarded,
            correctKeys,
            explanation: row.explanation,
        });
    }

    const incomingKeys = parsedBody.data?.selectedKeys;
    const selectedKeys =
        incomingKeys !== undefined
            ? normalizeKeys(incomingKeys)
            : (JSON.parse(row.selectedKeysJson) as string[]);

    if (incomingKeys !== undefined) {
        const options = JSON.parse(row.optionsJson) as Array<{ key: string }>;
        const validKeys = new Set(options.map((o) => o.key.toUpperCase()));
        for (const key of selectedKeys) {
            if (!validKeys.has(key)) {
                return NextResponse.json(
                    { error: `Invalid option key "${key}" for this question.` },
                    { status: 400 }
                );
            }
        }
        if (row.questionType === "single" && selectedKeys.length > 1) {
            return NextResponse.json(
                { error: "Single-select questions allow at most 1 selected key." },
                { status: 400 }
            );
        }
    }

    const graded = gradeQuestion({
        selectedKeys,
        correctKeys,
        marksCorrect: session.marksCorrect,
        negativePenalty: session.negativePenalty,
    });

    const nowMs = Date.now();
    db.update(sessionItems)
        .set({
            selectedKeysJson: JSON.stringify(graded.normalizedSelected),
            answeredAt: graded.normalizedSelected.length > 0 ? nowMs : null,
            isRevealed: 1,
            outcome: graded.outcome,
            marksAwarded: graded.marksAwarded,
        })
        .where(eq(sessionItems.id, row.id))
        .run();

    return NextResponse.json({
        itemId: row.id,
        isRevealed: true,
        selectedKeys: graded.normalizedSelected,
        outcome: graded.outcome,
        marksAwarded: graded.marksAwarded,
        correctKeys: graded.normalizedCorrect,
        explanation: row.explanation,
    });
}