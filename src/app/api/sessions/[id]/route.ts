import { asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { passages, questions, sessionItems, topics } from "@/db/schema";
import {
    finalizeIfExpired,
    SessionNotFoundError,
} from "@/lib/engine/finalize";

export const dynamic = "force-dynamic";

type RouteContext = {
    params: Promise<{ id: string }>;
};

function parsePositiveInt(raw: string): number | null {
    const num = Number(raw);
    return Number.isInteger(num) && num > 0 ? num : null;
}

export async function GET(_request: Request, context: RouteContext) {
    const { id } = await context.params;
    const sessionId = parsePositiveInt(id);
    if (!sessionId) {
        return NextResponse.json({ error: "Invalid session id." }, { status: 400 });
    }

    const nowMs = Date.now();
    let session;
    try {
        session = finalizeIfExpired(db, sessionId, nowMs, 0).session;
    } catch (err) {
        if (err instanceof SessionNotFoundError) {
            return NextResponse.json({ error: "Session not found." }, { status: 404 });
        }
        throw err;
    }

    const rows = db
        .select({
            itemId: sessionItems.id,
            questionId: sessionItems.questionId,
            position: sessionItems.position,
            sourceBucket: sessionItems.sourceBucket,
            renderGroupId: sessionItems.renderGroupId,
            selectedKeysJson: sessionItems.selectedKeysJson,
            isFlagged: sessionItems.isFlagged,
            isRevealed: sessionItems.isRevealed,
            outcome: sessionItems.outcome,
            marksAwarded: sessionItems.marksAwarded,
            timeSpentMs: sessionItems.timeSpentMs,
            answeredAt: sessionItems.answeredAt,
            questionType: questions.questionType,
            stem: questions.stem,
            optionsJson: questions.optionsJson,
            correctKeysJson: questions.correctKeysJson,
            explanation: questions.explanation,
            topicId: topics.id,
            topicName: topics.name,
            passageId: passages.id,
            passageTitle: passages.title,
            passageBody: passages.body,
            passageOrder: questions.passageOrder,
        })
        .from(sessionItems)
        .innerJoin(questions, eq(sessionItems.questionId, questions.id))
        .innerJoin(topics, eq(questions.topicId, topics.id))
        .leftJoin(passages, eq(questions.passageId, passages.id))
        .where(eq(sessionItems.sessionId, sessionId))
        .orderBy(asc(sessionItems.position))
        .all();

    const isSessionFinalized = session.status !== "in_progress";

    const items = rows.map((row) => {
        const canRevealAnswer =
            isSessionFinalized ||
            (session.mode === "practice" && row.isRevealed === 1);

        return {
            id: row.itemId,
            questionId: row.questionId,
            position: row.position,
            sourceBucket: row.sourceBucket,
            renderGroupId: row.renderGroupId,
            topicId: row.topicId,
            topicName: row.topicName,
            passage:
                row.passageId !== null
                    ? {
                        id: row.passageId,
                        title: row.passageTitle,
                        body: row.passageBody ?? "",
                        order: row.passageOrder,
                    }
                    : null,
            questionType: row.questionType,
            stem: row.stem,
            options: JSON.parse(row.optionsJson) as Array<{ key: string; text: string }>,
            selectedKeys: JSON.parse(row.selectedKeysJson) as string[],
            isFlagged: row.isFlagged === 1,
            isRevealed: row.isRevealed === 1,
            timeSpentMs: row.timeSpentMs,
            answeredAt: row.answeredAt,
            correctKeys: canRevealAnswer
                ? (JSON.parse(row.correctKeysJson) as string[])
                : null,
            explanation: canRevealAnswer ? row.explanation : null,
            outcome: canRevealAnswer ? row.outcome : null,
            marksAwarded: canRevealAnswer ? row.marksAwarded : null,
        };
    });

    return NextResponse.json({
        session,
        items,
        serverNow: nowMs,
    });
}