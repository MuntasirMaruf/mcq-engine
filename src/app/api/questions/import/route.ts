import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { importQuestionsFromBuffer } from "@/lib/engine/importer";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export async function POST(request: Request) {
    const formData = await request.formData().catch(() => null);
    if (!formData) {
        return NextResponse.json(
            { error: "Expected multipart/form-data upload." },
            { status: 400 }
        );
    }

    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
        return NextResponse.json(
            { error: "Please select a non-empty .csv, .xlsx, or .json file." },
            { status: 400 }
        );
    }

    if (file.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
            { error: "File exceeds 25 MB limit." },
            { status: 413 }
        );
    }

    const dryRun = formData.get("dryRun") === "true";

    try {
        const buffer = Buffer.from(await file.arrayBuffer());
        const summary = importQuestionsFromBuffer(db, buffer, file.name, {
            dryRun,
        });

        if (!dryRun && summary.errors.length > 0) {
            return NextResponse.json(
                {
                    error: `Validation failed with ${summary.errors.length} error(s).`,
                    summary,
                },
                { status: 400 }
            );
        }

        return NextResponse.json({ summary });
    } catch (err) {
        return NextResponse.json(
            {
                error:
                    err instanceof Error ? err.message : "Failed to parse import file.",
            },
            { status: 400 }
        );
    }
}