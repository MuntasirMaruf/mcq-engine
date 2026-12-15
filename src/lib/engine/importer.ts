import crypto from "node:crypto";
import path from "node:path";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { z } from "zod";
import { eq } from "drizzle-orm";
import type { AppDb } from "@/db/client";
import { passages, questions, questionStats, topics } from "@/db/schema";

export type OptionItem = {
    key: string;
    text: string;
};

export type NormalizedQuestion = {
    externalId: string;
    topic: string;
    passageExternalId: string | null;
    passageTitle: string | null;
    passageBody: string | null;
    passageOrder: number | null;
    questionType: "single" | "multi";
    stem: string;
    options: OptionItem[];
    correctKeys: string[];
    explanation: string | null;
    isActive: number;
    contentHash: string;
};

export type ImportSummary = {
    filename: string;
    totalParsed: number;
    validCount: number;
    newCount: number;
    updatedCount: number;
    unchangedCount: number;
    singleCount: number;
    multiCount: number;
    topicsCount: number;
    passagesCount: number;
    skippedDuplicatesCount: number;
    duplicateNotes: string[];
    committedCount: number;
    dryRun: boolean;
    errors: string[];
};

const OptionSchema = z.object({
    key: z.string().trim().min(1),
    text: z.string().trim().min(1),
});

const ParsedRowSchema = z
    .object({
        externalId: z.string().trim().min(1, "external_id is required"),
        topic: z.string().trim().min(1, "topic is required"),
        passageExternalId: z.string().trim().nullable(),
        passageTitle: z.string().trim().nullable(),
        passageBody: z.string().trim().nullable(),
        passageOrder: z.number().int().positive().nullable(),
        questionType: z.enum(["single", "multi"]),
        stem: z.string().trim().min(1, "stem is required"),
        options: z.array(OptionSchema).min(2, "at least 2 options are required"),
        correctKeys: z
            .array(z.string().trim().min(1))
            .min(1, "at least 1 correct key is required"),
        explanation: z.string().trim().nullable(),
        isActive: z.union([z.literal(0), z.literal(1)]),
    })
    .superRefine((row, ctx) => {
        const optionKeys = new Set(row.options.map((o) => o.key));

        if (optionKeys.size !== row.options.length) {
            ctx.addIssue({
                code: "custom",
                message: "duplicate option keys found",
            });
        }

        for (const key of row.correctKeys) {
            if (!optionKeys.has(key)) {
                ctx.addIssue({
                    code: "custom",
                    message: `correct key "${key}" does not exist in options [${Array.from(optionKeys).join(", ")}]`,
                });
            }
        }

        if (row.questionType === "single" && row.correctKeys.length !== 1) {
            ctx.addIssue({
                code: "custom",
                message: `single-select question must have exactly 1 correct key (got ${row.correctKeys.length})`,
            });
        }

        if (row.passageExternalId !== null && row.passageOrder === null) {
            ctx.addIssue({
                code: "custom",
                message: "passage_order is required when passage_external_id is set",
            });
        }

        if (row.passageExternalId === null && row.passageOrder !== null) {
            ctx.addIssue({
                code: "custom",
                message: "passage_order was provided without passage_external_id",
            });
        }
    });

function stripBom(text: string): string {
    return text.replace(/^\uFEFF/, "");
}

function asTrimmedString(value: unknown): string {
    if (value === null || value === undefined) return "";
    return String(value).trim();
}

function normalizeForDedupe(text: string): string {
    return text.trim().replace(/\s+/g, " ").toLowerCase();
}

function computeDedupeFingerprint(
    stem: string,
    options: OptionItem[],
    passageExternalId: string | null
): string {
    const canonical = JSON.stringify({
        stem: normalizeForDedupe(stem),
        options: options.map((o) => normalizeForDedupe(o.text)).sort(),
        passage: passageExternalId ?? "",
    });
    return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function computeQuestionContentHash(
    row: Omit<NormalizedQuestion, "contentHash">
): string {
    const canonical = JSON.stringify({
        topic: row.topic,
        passageExternalId: row.passageExternalId,
        passageOrder: row.passageOrder,
        questionType: row.questionType,
        stem: row.stem,
        options: row.options,
        correctKeys: row.correctKeys,
        explanation: row.explanation,
        isActive: row.isActive,
    });
    return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function parseRowsFromBuffer(
    buffer: Buffer,
    filename: string
): Record<string, unknown>[] {
    const ext = path.extname(filename).toLowerCase();

    if (ext === ".csv") {
        const content = stripBom(buffer.toString("utf8"));
        const parsed = Papa.parse<Record<string, unknown>>(content, {
            header: true,
            skipEmptyLines: true,
        });
        if (parsed.errors.length > 0) {
            const first = parsed.errors[0];
            throw new Error(`CSV parse error at row ${first.row}: ${first.message}`);
        }
        return parsed.data;
    }

    if (ext === ".xlsx" || ext === ".xls") {
        const workbook = XLSX.read(buffer, { type: "buffer" });
        const firstSheet = workbook.SheetNames[0];
        if (!firstSheet) {
            throw new Error("Excel workbook has no sheets.");
        }
        return XLSX.utils.sheet_to_json<Record<string, unknown>>(
            workbook.Sheets[firstSheet],
            { defval: "" }
        );
    }

    if (ext === ".json") {
        const parsed = JSON.parse(stripBom(buffer.toString("utf8"))) as unknown;
        if (Array.isArray(parsed)) {
            return parsed as Record<string, unknown>[];
        }
        if (
            parsed &&
            typeof parsed === "object" &&
            Array.isArray((parsed as { questions?: unknown }).questions)
        ) {
            return (parsed as { questions: Record<string, unknown>[] }).questions;
        }
        throw new Error(
            "JSON must be an array of question objects or { questions: [...] }."
        );
    }

    throw new Error(
        `Unsupported file extension "${ext}". Use .csv, .xlsx, or .json.`
    );
}

function parseOptions(raw: Record<string, unknown>): OptionItem[] {
    const optionsJsonRaw = raw.options_json ?? raw.options;
    if (typeof optionsJsonRaw === "string" && optionsJsonRaw.trim().length > 0) {
        const parsed = JSON.parse(optionsJsonRaw) as Array<{
            key?: unknown;
            text?: unknown;
        }>;
        return parsed.map((item) => ({
            key: asTrimmedString(item.key).toUpperCase(),
            text: asTrimmedString(item.text),
        }));
    }
    if (Array.isArray(optionsJsonRaw)) {
        return optionsJsonRaw.map((item) => ({
            key: asTrimmedString((item as { key?: unknown }).key).toUpperCase(),
            text: asTrimmedString((item as { text?: unknown }).text),
        }));
    }

    const flatKeys = ["a", "b", "c", "d", "e", "f"] as const;
    const options: OptionItem[] = [];
    for (const letter of flatKeys) {
        const text = asTrimmedString(
            raw[`option_${letter}`] ?? raw[`option_${letter.toUpperCase()}`]
        );
        if (text.length > 0) {
            options.push({ key: letter.toUpperCase(), text });
        }
    }
    return options;
}

function parseCorrectKeys(raw: Record<string, unknown>): string[] {
    const val = raw.correct_keys ?? raw.correct_keys_json ?? raw.answer;
    let keys: string[] = [];

    if (Array.isArray(val)) {
        keys = val.map((k) => asTrimmedString(k).toUpperCase()).filter(Boolean);
    } else {
        const str = asTrimmedString(val);
        if (str.startsWith("[")) {
            const arr = JSON.parse(str) as unknown[];
            keys = arr.map((k) => asTrimmedString(k).toUpperCase()).filter(Boolean);
        } else if (str.length > 0) {
            keys = str
                .split(/[,;|]+/)
                .map((k) => k.trim().toUpperCase())
                .filter(Boolean);
        }
    }

    return Array.from(new Set(keys)).sort();
}

export function normalizeAndValidateRows(
    db: AppDb,
    rawRows: Record<string, unknown>[]
): {
    validRows: NormalizedQuestion[];
    rowsToCommit: NormalizedQuestion[];
    newCount: number;
    updatedCount: number;
    unchangedCount: number;
    errors: string[];
    duplicateNotes: string[];
} {
    const validRows: NormalizedQuestion[] = [];
    const rowsToCommit: NormalizedQuestion[] = [];
    let newCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;
    const errors: string[] = [];
    const duplicateNotes: string[] = [];
    const seenExternalIds = new Set<string>();
    const filePassages = new Map<string, { title: string | null; body: string }>();

    const existingPassageRows = db
        .select({ externalId: passages.externalId })
        .from(passages)
        .all();
    const dbPassageIds = new Set(existingPassageRows.map((p) => p.externalId));

    const existingQuestions = db
        .select({
            externalId: questions.externalId,
            contentHash: questions.contentHash,
            stem: questions.stem,
            optionsJson: questions.optionsJson,
            passageExternalId: passages.externalId,
        })
        .from(questions)
        .leftJoin(passages, eq(questions.passageId, passages.id))
        .all();

    const fingerprintToExternalId = new Map<string, string>();
    const existingHashByExternalId = new Map<string, string>();

    for (const eqRow of existingQuestions) {
        existingHashByExternalId.set(eqRow.externalId, eqRow.contentHash);
        const opts = JSON.parse(eqRow.optionsJson) as OptionItem[];
        const fp = computeDedupeFingerprint(
            eqRow.stem,
            opts,
            eqRow.passageExternalId
        );
        fingerprintToExternalId.set(fp, eqRow.externalId);
    }

    rawRows.forEach((raw, idx) => {
        const rowNumber = idx + 1;
        try {
            const options = parseOptions(raw);
            const correctKeys = parseCorrectKeys(raw);

            const rawType = asTrimmedString(raw.question_type).toLowerCase();
            const inferredType =
                rawType === "single" || rawType === "multi"
                    ? rawType
                    : correctKeys.length > 1
                        ? "multi"
                        : "single";

            const passageExternalId =
                asTrimmedString(raw.passage_external_id) || null;
            const passageTitle = asTrimmedString(raw.passage_title) || null;
            const passageBody = asTrimmedString(raw.passage_body) || null;
            const rawOrder = asTrimmedString(raw.passage_order);
            const passageOrder = rawOrder.length > 0 ? Number(rawOrder) : null;

            const rawActive = asTrimmedString(raw.is_active);
            const isActive =
                rawActive === "0" || rawActive.toLowerCase() === "false" ? 0 : 1;

            const candidate = {
                externalId: asTrimmedString(raw.external_id),
                topic: asTrimmedString(raw.topic),
                passageExternalId,
                passageTitle,
                passageBody,
                passageOrder:
                    passageOrder !== null && !Number.isNaN(passageOrder)
                        ? passageOrder
                        : null,
                questionType: inferredType,
                stem: asTrimmedString(raw.stem),
                options,
                correctKeys,
                explanation: asTrimmedString(raw.explanation) || null,
                isActive,
            };

            const parsed = ParsedRowSchema.safeParse(candidate);
            if (!parsed.success) {
                const msg = parsed.error.issues.map((i) => i.message).join("; ");
                errors.push(
                    `Row ${rowNumber} (${candidate.externalId || "no-id"}): ${msg}`
                );
                return;
            }

            const data = parsed.data;

            if (seenExternalIds.has(data.externalId)) {
                errors.push(
                    `Row ${rowNumber}: duplicate external_id "${data.externalId}" in input file`
                );
                return;
            }
            seenExternalIds.add(data.externalId);

            if (data.passageExternalId) {
                if (data.passageBody) {
                    const existingInFile = filePassages.get(data.passageExternalId);
                    if (existingInFile && existingInFile.body !== data.passageBody) {
                        errors.push(
                            `Row ${rowNumber}: conflicting passage_body for "${data.passageExternalId}"`
                        );
                        return;
                    }
                    filePassages.set(data.passageExternalId, {
                        title: data.passageTitle,
                        body: data.passageBody,
                    });
                } else if (
                    !filePassages.has(data.passageExternalId) &&
                    !dbPassageIds.has(data.passageExternalId)
                ) {
                    errors.push(
                        `Row ${rowNumber}: passage "${data.passageExternalId}" has no passage_body in file and does not exist in DB`
                    );
                    return;
                }
            }

            const dedupeFp = computeDedupeFingerprint(
                data.stem,
                data.options,
                data.passageExternalId
            );
            const existingMatch = fingerprintToExternalId.get(dedupeFp);
            if (existingMatch && existingMatch !== data.externalId) {
                duplicateNotes.push(
                    `Row ${rowNumber} (${data.externalId}): duplicate content of ${existingMatch} (skipped)`
                );
                return;
            }
            fingerprintToExternalId.set(dedupeFp, data.externalId);

            const contentHash = computeQuestionContentHash(data);
            const normalizedRow: NormalizedQuestion = {
                ...data,
                contentHash,
            };
            validRows.push(normalizedRow);

            const prevHash = existingHashByExternalId.get(data.externalId);
            if (prevHash === undefined) {
                newCount++;
                rowsToCommit.push(normalizedRow);
            } else if (prevHash === contentHash) {
                unchangedCount++;
            } else {
                updatedCount++;
                rowsToCommit.push(normalizedRow);
            }
        } catch (err) {
            errors.push(
                `Row ${rowNumber}: ${err instanceof Error ? err.message : String(err)}`
            );
        }
    });

    return {
        validRows,
        rowsToCommit,
        newCount,
        updatedCount,
        unchangedCount,
        errors,
        duplicateNotes,
    };
}

export function upsertNormalizedQuestions(
    db: AppDb,
    rows: NormalizedQuestion[]
): number {
    const now = Date.now();
    let insertedOrUpdated = 0;

    db.transaction((tx) => {
        const topicCache = new Map<string, number>();
        const passageCache = new Map<string, number>();

        for (const row of rows) {
            let topicId = topicCache.get(row.topic);
            if (topicId === undefined) {
                tx.insert(topics)
                    .values({ name: row.topic })
                    .onConflictDoNothing()
                    .run();
                const foundTopic = tx
                    .select({ id: topics.id })
                    .from(topics)
                    .where(eq(topics.name, row.topic))
                    .get();
                if (!foundTopic) {
                    throw new Error(`Failed to resolve topic "${row.topic}"`);
                }
                topicId = foundTopic.id;
                topicCache.set(row.topic, topicId);
            }

            let passageId: number | null = null;
            if (row.passageExternalId) {
                passageId = passageCache.get(row.passageExternalId) ?? null;
                if (passageId === null) {
                    if (row.passageBody) {
                        tx.insert(passages)
                            .values({
                                externalId: row.passageExternalId,
                                title: row.passageTitle,
                                body: row.passageBody,
                                createdAt: now,
                            })
                            .onConflictDoUpdate({
                                target: passages.externalId,
                                set: {
                                    title: row.passageTitle,
                                    body: row.passageBody,
                                },
                            })
                            .run();
                    }
                    const foundPassage = tx
                        .select({ id: passages.id })
                        .from(passages)
                        .where(eq(passages.externalId, row.passageExternalId))
                        .get();
                    if (!foundPassage) {
                        throw new Error(
                            `Passage "${row.passageExternalId}" could not be resolved.`
                        );
                    }
                    passageId = foundPassage.id;
                    passageCache.set(row.passageExternalId, passageId);
                }
            }

            const savedQuestion = tx
                .insert(questions)
                .values({
                    externalId: row.externalId,
                    contentHash: row.contentHash,
                    topicId,
                    passageId,
                    passageOrder: row.passageOrder,
                    questionType: row.questionType,
                    stem: row.stem,
                    optionsJson: JSON.stringify(row.options),
                    correctKeysJson: JSON.stringify(row.correctKeys),
                    explanation: row.explanation,
                    isActive: row.isActive,
                    createdAt: now,
                    updatedAt: now,
                })
                .onConflictDoUpdate({
                    target: questions.externalId,
                    set: {
                        contentHash: row.contentHash,
                        topicId,
                        passageId,
                        passageOrder: row.passageOrder,
                        questionType: row.questionType,
                        stem: row.stem,
                        optionsJson: JSON.stringify(row.options),
                        correctKeysJson: JSON.stringify(row.correctKeys),
                        explanation: row.explanation,
                        isActive: row.isActive,
                        updatedAt: now,
                    },
                })
                .returning({ id: questions.id })
                .get();

            tx.insert(questionStats)
                .values({ questionId: savedQuestion.id })
                .onConflictDoNothing()
                .run();

            insertedOrUpdated++;
        }
    });

    return insertedOrUpdated;
}

export function importQuestionsFromBuffer(
    db: AppDb,
    buffer: Buffer,
    filename: string,
    options: { dryRun?: boolean } = {}
): ImportSummary {
    const dryRun = options.dryRun ?? false;
    const rawRows = parseRowsFromBuffer(buffer, filename);
    const {
        validRows,
        rowsToCommit,
        newCount,
        updatedCount,
        unchangedCount,
        errors,
        duplicateNotes,
    } = normalizeAndValidateRows(db, rawRows);

    const uniqueTopics = new Set(validRows.map((r) => r.topic)).size;
    const uniquePassages = new Set(
        validRows.map((r) => r.passageExternalId).filter(Boolean)
    ).size;
    const singleCount = validRows.filter((r) => r.questionType === "single").length;
    const multiCount = validRows.filter((r) => r.questionType === "multi").length;

    const committedCount =
        errors.length === 0 && !dryRun && rowsToCommit.length > 0
            ? upsertNormalizedQuestions(db, rowsToCommit)
            : 0;

    return {
        filename: path.basename(filename),
        totalParsed: rawRows.length,
        validCount: validRows.length,
        newCount,
        updatedCount,
        unchangedCount,
        singleCount,
        multiCount,
        topicsCount: uniqueTopics,
        passagesCount: uniquePassages,
        skippedDuplicatesCount: duplicateNotes.length,
        duplicateNotes,
        committedCount,
        dryRun,
        errors,
    };
}