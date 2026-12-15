import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/client";
import { questions, sessionItems } from "@/db/schema";
import {
    finalizeIfExpired,
    SessionNotFoundError,
} from "@/lib/engine/finalize";
import { normalizeKeys } from "@/lib/engine/grader";

export const dynamic = "force-dynamic";

type RouteContext = {
    params: Promise<{ id: string; itemId: string }>;
};

const PatchItemSchema = z.object({
    selectedKeys: z.array(z.string()).optional(),
    isFlagged: z.boolean().optional(),
    timeSpentDeltaMs: z.number().int().min(0).max(3_600_000).optional(),
});

function parsePositiveInt(raw: string): number | null {
    const num = Number(raw);
    return Number.isInteger(num) && num > 0 ? num : null;
}

export async function PATCH(request: Request, context: RouteContext) {
    const { id, itemId: rawItemId } = await context.params;
    const sessionId = parsePositiveInt(id);
    const itemId = parsePositiveInt(rawItemId);
    if (!sessionId || !itemId) {
        return NextResponse.json(
            { error: "Invalid session or item id." },
            { status: 400 }
        );
    }

    const rawBody = await request.json().catch(() => null);
    if (!rawBody) {
        return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = PatchItemSchema.safeParse(rawBody);
    if (!parsed.success) {
        return NextResponse.json(
            { error: parsed.error.issues.map((i) => i.message).join("; ") },
            { status: 400 }
        );
    }

    const nowMs = Date.now();
    let sessionState;
    try {
        // Allow 2000ms network grace for in-flight saves when timer hits 00:00
        sessionState = finalizeIfExpired(db, sessionId, nowMs, 2000);
    } catch (err) {
        if (err instanceof SessionNotFoundError) {
            return NextResponse.json({ error: "Session not found." }, { status: 404 });
        }
        throw err;
    }

    if (sessionState.expired || sessionState.session.status !== "in_progress") {
        return NextResponse.json(
            {
                error: "Session is closed or timed out.",
                status: sessionState.session.status,
            },
            { status: 409 }
        );
    }

    const row = db
        .select({
            id: sessionItems.id,
            isRevealed: sessionItems.isRevealed,
            questionType: questions.questionType,
            optionsJson: questions.optionsJson,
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

    const input = parsed.data;

    if (
        sessionState.session.mode === "practice" &&
        row.isRevealed === 1 &&
        input.selectedKeys !== undefined
    ) {
        return NextResponse.json(
            { error: "Answer is already checked and locked." },
            { status: 409 }
        );
    }

    const updates: {
        selectedKeysJson?: string;
        answeredAt?: number | null;
        isFlagged?: number;
        timeSpentMs?: ReturnType<typeof sql<number>>;
    } = {};

    if (input.selectedKeys !== undefined) {
        const normalized = normalizeKeys(input.selectedKeys);
        const options = JSON.parse(row.optionsJson) as Array<{ key: string }>;
        const validKeys = new Set(options.map((o) => o.key.toUpperCase()));

        for (const key of normalized) {
            if (!validKeys.has(key)) {
                return NextResponse.json(
                    { error: `Invalid option key "${key}" for this question.` },
                    { status: 400 }
                );
            }
        }

        if (row.questionType === "single" && normalized.length > 1) {
            return NextResponse.json(
                { error: "Single-select questions allow at most 1 selected key." },
                { status: 400 }
            );
        }

        updates.selectedKeysJson = JSON.stringify(normalized);
        updates.answeredAt = normalized.length > 0 ? nowMs : null;
    }

    if (input.isFlagged !== undefined) {
        updates.isFlagged = input.isFlagged ? 1 : 0;
    }

    if (input.timeSpentDeltaMs !== undefined && input.timeSpentDeltaMs > 0) {
        updates.timeSpentMs = sql<number>`${sessionItems.timeSpentMs} + ${input.timeSpentDeltaMs}`;
    }

    const updated =
        Object.keys(updates).length > 0
            ? db
                .update(sessionItems)
                .set(updates)
                .where(eq(sessionItems.id, row.id))
                .returning()
                .get()
            : db
                .select()
                .from(sessionItems)
                .where(eq(sessionItems.id, row.id))
                .get();

    return NextResponse.json({
        item: {
            id: updated!.id,
            selectedKeys: JSON.parse(updated!.selectedKeysJson) as string[],
            isFlagged: updated!.isFlagged === 1,
            isRevealed: updated!.isRevealed === 1,
            timeSpentMs: updated!.timeSpentMs,
            answeredAt: updated!.answeredAt,
        },
    });
}