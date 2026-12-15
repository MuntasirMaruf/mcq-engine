import { asc, desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { scoringPresets } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET() {
    const presets = db
        .select()
        .from(scoringPresets)
        .orderBy(desc(scoringPresets.isDefault), asc(scoringPresets.id))
        .all();

    return NextResponse.json({ presets });
}