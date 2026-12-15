import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/client";
import { finalizeSession, SessionNotFoundError } from "@/lib/engine/finalize";

export const dynamic = "force-dynamic";

type RouteContext = {
    params: Promise<{ id: string }>;
};

const SubmitSchema = z
    .object({
        reason: z.enum(["completed", "timed_out"]).optional(),
    })
    .optional();

function parsePositiveInt(raw: string): number | null {
    const num = Number(raw);
    return Number.isInteger(num) && num > 0 ? num : null;
}

export async function POST(request: Request, context: RouteContext) {
    const { id } = await context.params;
    const sessionId = parsePositiveInt(id);
    if (!sessionId) {
        return NextResponse.json({ error: "Invalid session id." }, { status: 400 });
    }

    const rawBody = await request.json().catch(() => ({}));
    const parsed = SubmitSchema.safeParse(rawBody);
    if (!parsed.success) {
        return NextResponse.json(
            { error: parsed.error.issues.map((i) => i.message).join("; ") },
            { status: 400 }
        );
    }

    try {
        const result = finalizeSession(db, sessionId, {
            targetStatus: parsed.data?.reason ?? "completed",
        });
        return NextResponse.json({
            session: result.session,
            alreadyFinalized: result.alreadyFinalized,
        });
    } catch (err) {
        if (err instanceof SessionNotFoundError) {
            return NextResponse.json({ error: "Session not found." }, { status: 404 });
        }
        throw err;
    }
}