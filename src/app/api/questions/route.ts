import { and, asc, desc, eq, like, or, sql, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { questions, questionStats, topics } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").trim();
    const topicIdRaw = searchParams.get("topicId");
    const status = searchParams.get("status") ?? "all";
    const type = searchParams.get("type") ?? "all";
    const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
    const pageSize = Math.min(
        100,
        Math.max(1, Number(searchParams.get("pageSize") ?? "25") || 25)
    );

    const conditions: SQL[] = [];

    if (q.length > 0) {
        const pattern = `%${q}%`;
        const matchExpr = or(
            like(questions.stem, pattern),
            like(questions.externalId, pattern)
        );
        if (matchExpr) conditions.push(matchExpr);
    }

    if (topicIdRaw && topicIdRaw !== "all") {
        const topicId = Number(topicIdRaw);
        if (Number.isInteger(topicId) && topicId > 0) {
            conditions.push(eq(questions.topicId, topicId));
        }
    }

    if (status === "active") {
        conditions.push(eq(questions.isActive, 1));
    } else if (status === "archived") {
        conditions.push(eq(questions.isActive, 0));
    }

    if (type === "single" || type === "multi") {
        conditions.push(eq(questions.questionType, type));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const countRow = db
        .select({ total: sql<number>`count(*)` })
        .from(questions)
        .where(whereClause)
        .get();

    const total = countRow?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const rows = db
        .select({
            id: questions.id,
            externalId: questions.externalId,
            topicId: questions.topicId,
            topicName: topics.name,
            passageId: questions.passageId,
            passageOrder: questions.passageOrder,
            questionType: questions.questionType,
            stem: questions.stem,
            optionsJson: questions.optionsJson,
            correctKeysJson: questions.correctKeysJson,
            explanation: questions.explanation,
            isActive: questions.isActive,
            updatedAt: questions.updatedAt,
            examAttemptsCount: sql<number>`coalesce(${questionStats.examAttemptsCount}, 0)`,
            mistakeWeight: sql<number>`coalesce(${questionStats.mistakeWeight}, 0)`,
        })
        .from(questions)
        .innerJoin(topics, eq(questions.topicId, topics.id))
        .leftJoin(questionStats, eq(questions.id, questionStats.questionId))
        .where(whereClause)
        .orderBy(desc(questions.id))
        .limit(pageSize)
        .offset(offset)
        .all();

    const allTopics = db
        .select({ id: topics.id, name: topics.name })
        .from(topics)
        .orderBy(asc(topics.name))
        .all();

    const items = rows.map((r) => ({
        id: r.id,
        externalId: r.externalId,
        topicId: r.topicId,
        topicName: r.topicName,
        passageId: r.passageId,
        passageOrder: r.passageOrder,
        questionType: r.questionType,
        stem: r.stem,
        options: JSON.parse(r.optionsJson) as Array<{ key: string; text: string }>,
        correctKeys: JSON.parse(r.correctKeysJson) as string[],
        explanation: r.explanation,
        isActive: r.isActive === 1,
        updatedAt: r.updatedAt,
        examAttemptsCount: r.examAttemptsCount,
        mistakeWeight: r.mistakeWeight,
    }));

    return NextResponse.json({
        items,
        total,
        page: safePage,
        pageSize,
        totalPages,
        topics: allTopics,
    });
}