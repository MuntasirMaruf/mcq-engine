import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/client";
import { passages, questions, sessionItems, topics } from "@/db/schema";
import { normalizeKeys } from "@/lib/engine/grader";
import { computeQuestionContentHash } from "@/lib/engine/importer";

export const dynamic = "force-dynamic";

type RouteContext = {
    params: Promise<{ id: string }>;
};

const EditQuestionSchema = z.object({
    topicName: z.string().trim().min(1).optional(),
    questionType: z.enum(["single", "multi"]).optional(),
    stem: z.string().trim().min(1).optional(),
    options: z
        .array(
            z.object({
                key: z.string().trim().min(1),
                text: z.string().trim().min(1),
            })
        )
        .min(2)
        .optional(),
    correctKeys: z.array(z.string().trim().min(1)).min(1).optional(),
    explanation: z.string().trim().nullable().optional(),
    isActive: z.boolean().optional(),
});

function parsePositiveInt(raw: string): number | null {
    const num = Number(raw);
    return Number.isInteger(num) && num > 0 ? num : null;
}

export async function PATCH(request: Request, context: RouteContext) {
    const { id } = await context.params;
    const questionId = parsePositiveInt(id);
    if (!questionId) {
        return NextResponse.json(
            { error: "Invalid question id." },
            { status: 400 }
        );
    }

    const rawBody = await request.json().catch(() => null);
    if (!rawBody) {
        return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = EditQuestionSchema.safeParse(rawBody);
    if (!parsed.success) {
        return NextResponse.json(
            { error: parsed.error.issues.map((i) => i.message).join("; ") },
            { status: 400 }
        );
    }

    const existing = db
        .select({
            question: questions,
            topicName: topics.name,
            passageExternalId: passages.externalId,
        })
        .from(questions)
        .innerJoin(topics, eq(questions.topicId, topics.id))
        .leftJoin(passages, eq(questions.passageId, passages.id))
        .where(eq(questions.id, questionId))
        .get();

    if (!existing) {
        return NextResponse.json(
            { error: "Question not found." },
            { status: 404 }
        );
    }

    const input = parsed.data;
    const nextTopicName = input.topicName ?? existing.topicName;
    const nextStem = input.stem ?? existing.question.stem;
    const nextOptions = (
        input.options ??
        (JSON.parse(existing.question.optionsJson) as Array<{
            key: string;
            text: string;
        }>)
    ).map((o) => ({ key: o.key.trim().toUpperCase(), text: o.text.trim() }));

    const optionKeys = new Set(nextOptions.map((o) => o.key));
    if (optionKeys.size !== nextOptions.length) {
        return NextResponse.json(
            { error: "Duplicate option keys are not allowed." },
            { status: 400 }
        );
    }

    const nextCorrectKeys = normalizeKeys(
        input.correctKeys ??
        (JSON.parse(existing.question.correctKeysJson) as string[])
    );

    for (const key of nextCorrectKeys) {
        if (!optionKeys.has(key)) {
            return NextResponse.json(
                { error: `Correct key "${key}" does not exist in options.` },
                { status: 400 }
            );
        }
    }

    const nextType = input.questionType ?? existing.question.questionType;
    if (nextType === "single" && nextCorrectKeys.length !== 1) {
        return NextResponse.json(
            { error: "Single-select question must have exactly 1 correct key." },
            { status: 400 }
        );
    }

    const nextExplanation =
        input.explanation !== undefined
            ? input.explanation
            : existing.question.explanation;
    const nextIsActive =
        input.isActive !== undefined
            ? input.isActive
                ? 1
                : 0
            : existing.question.isActive;

    const nextHash = computeQuestionContentHash({
        externalId: existing.question.externalId,
        topic: nextTopicName,
        passageExternalId: existing.passageExternalId,
        passageTitle: null,
        passageBody: null,
        passageOrder: existing.question.passageOrder,
        questionType: nextType,
        stem: nextStem,
        options: nextOptions,
        correctKeys: nextCorrectKeys,
        explanation: nextExplanation,
        isActive: nextIsActive,
    });

    const now = Date.now();
    const updated = db.transaction((tx) => {
        tx.insert(topics)
            .values({ name: nextTopicName })
            .onConflictDoNothing()
            .run();
        const resolvedTopic = tx
            .select({ id: topics.id })
            .from(topics)
            .where(eq(topics.name, nextTopicName))
            .get()!;

        return tx
            .update(questions)
            .set({
                topicId: resolvedTopic.id,
                questionType: nextType,
                stem: nextStem,
                optionsJson: JSON.stringify(nextOptions),
                correctKeysJson: JSON.stringify(nextCorrectKeys),
                explanation: nextExplanation,
                isActive: nextIsActive,
                contentHash: nextHash,
                updatedAt: now,
            })
            .where(eq(questions.id, questionId))
            .returning()
            .get();
    });

    return NextResponse.json({
        question: {
            id: updated.id,
            externalId: updated.externalId,
            topicId: updated.topicId,
            topicName: nextTopicName,
            questionType: updated.questionType,
            stem: updated.stem,
            options: nextOptions,
            correctKeys: nextCorrectKeys,
            explanation: updated.explanation,
            isActive: updated.isActive === 1,
            updatedAt: updated.updatedAt,
        },
    });
}

export async function DELETE(_request: Request, context: RouteContext) {
    const { id } = await context.params;
    const questionId = parsePositiveInt(id);
    if (!questionId) {
        return NextResponse.json(
            { error: "Invalid question id." },
            { status: 400 }
        );
    }

    const existing = db
        .select({ id: questions.id })
        .from(questions)
        .where(eq(questions.id, questionId))
        .get();

    if (!existing) {
        return NextResponse.json(
            { error: "Question not found." },
            { status: 404 }
        );
    }

    const usage = db
        .select({ count: sql<number>`count(*)` })
        .from(sessionItems)
        .where(eq(sessionItems.questionId, questionId))
        .get();

    if ((usage?.count ?? 0) > 0) {
        return NextResponse.json(
            {
                error:
                    "This question appears in past exam/practice sessions. Archive it instead to preserve historical results.",
            },
            { status: 409 }
        );
    }

    db.delete(questions).where(eq(questions.id, questionId)).run();
    return NextResponse.json({ deleted: true, id: questionId });
}