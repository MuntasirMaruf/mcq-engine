import { inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/client";
import { questions, sessionItems } from "@/db/schema";

export const dynamic = "force-dynamic";

const BulkActionSchema = z.object({
    action: z.enum(["delete", "archive", "restore"]),
    ids: z.array(z.number().int().positive()).min(1).max(200),
});

export async function POST(request: Request) {
    const rawBody = await request.json().catch(() => null);
    if (!rawBody) {
        return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = BulkActionSchema.safeParse(rawBody);
    if (!parsed.success) {
        return NextResponse.json(
            { error: parsed.error.issues.map((i) => i.message).join("; ") },
            { status: 400 }
        );
    }

    const { action } = parsed.data;
    const uniqueIds = Array.from(new Set(parsed.data.ids));

    if (action === "archive" || action === "restore") {
        const now = Date.now();
        const res = db
            .update(questions)
            .set({
                isActive: action === "restore" ? 1 : 0,
                updatedAt: now,
            })
            .where(inArray(questions.id, uniqueIds))
            .run();

        return NextResponse.json({
            action,
            updatedCount: res.changes,
        });
    }

    const result = db.transaction((tx) => {
        const usedRows = tx
            .selectDistinct({ questionId: sessionItems.questionId })
            .from(sessionItems)
            .where(inArray(sessionItems.questionId, uniqueIds))
            .all();

        const usedSet = new Set(usedRows.map((r) => r.questionId));
        const deletableIds = uniqueIds.filter((id) => !usedSet.has(id));
        const blockedCount = uniqueIds.length - deletableIds.length;

        let deletedCount = 0;
        if (deletableIds.length > 0) {
            deletedCount = tx
                .delete(questions)
                .where(inArray(questions.id, deletableIds))
                .run().changes;
        }

        return { deletedCount, blockedCount };
    });

    return NextResponse.json({
        action,
        deletedCount: result.deletedCount,
        blockedCount: result.blockedCount,
    });
}