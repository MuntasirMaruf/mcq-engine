import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { createDbConnection, type AppDb } from "@/db/client";
import { questions, questionStats } from "@/db/schema";
import { importQuestionsFromBuffer } from "@/lib/engine/importer";

function createTestSchema(sqlite: Database.Database) {
    sqlite.exec(`
    CREATE TABLE topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );
    CREATE TABLE passages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_id TEXT NOT NULL UNIQUE,
      title TEXT,
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_id TEXT NOT NULL UNIQUE,
      content_hash TEXT NOT NULL,
      topic_id INTEGER NOT NULL REFERENCES topics(id),
      passage_id INTEGER REFERENCES passages(id),
      passage_order INTEGER,
      question_type TEXT NOT NULL,
      stem TEXT NOT NULL,
      options_json TEXT NOT NULL,
      correct_keys_json TEXT NOT NULL,
      explanation TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE question_stats (
      question_id INTEGER PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
      exam_attempts_count INTEGER NOT NULL DEFAULT 0,
      exam_correct_count INTEGER NOT NULL DEFAULT 0,
      exam_wrong_count INTEGER NOT NULL DEFAULT 0,
      exam_skipped_count INTEGER NOT NULL DEFAULT 0,
      consecutive_correct INTEGER NOT NULL DEFAULT 0,
      mistake_weight REAL NOT NULL DEFAULT 0,
      last_exam_at INTEGER
    );
  `);
}

describe("importQuestionsFromBuffer", () => {
    let sqlite: Database.Database;
    let db: AppDb;

    beforeEach(() => {
        const conn = createDbConnection(":memory:");
        sqlite = conn.sqlite;
        db = conn.db;
        createTestSchema(sqlite);
    });

    afterEach(() => {
        sqlite.close();
    });

    it("strips UTF-8 BOM and imports Bengali CSV questions", () => {
        const csvWithBom =
            "\uFEFFexternal_id,topic,stem,option_a,option_b,option_c,option_d,correct_keys\n" +
            'BN-1,বাংলা,"ভিন্ন অর্থবোধক শব্দ কোনটি?",রেষ,দ্বেষ,বাদানুবাদ,হিংসা,C\n';

        const res = importQuestionsFromBuffer(
            db,
            Buffer.from(csvWithBom, "utf8"),
            "bengali.csv"
        );

        expect(res.errors).toEqual([]);
        expect(res.newCount).toBe(1);
        expect(res.committedCount).toBe(1);

        const saved = db
            .select()
            .from(questions)
            .where(eq(questions.externalId, "BN-1"))
            .get();
        expect(saved?.stem).toBe("ভিন্ন অর্থবোধক শব্দ কোনটি?");
        expect(saved?.correctKeysJson).toBe('["C"]');
    });

    it("supports dryRun without mutating SQLite and catches invalid rows", () => {
        const json = JSON.stringify([
            {
                external_id: "BAD-1",
                topic: "Math",
                stem: "2+2=?",
                option_a: "3",
                option_b: "4",
                correct_keys: "Z",
            },
        ]);

        const badRes = importQuestionsFromBuffer(
            db,
            Buffer.from(json, "utf8"),
            "bad.json",
            { dryRun: true }
        );
        expect(badRes.errors).toHaveLength(1);
        expect(badRes.errors[0]).toContain('correct key "Z"');
        expect(badRes.committedCount).toBe(0);

        const validJson = JSON.stringify([
            {
                external_id: "OK-1",
                topic: "Math",
                stem: "2+2=?",
                option_a: "3",
                option_b: "4",
                correct_keys: "B",
            },
        ]);

        const dryRes = importQuestionsFromBuffer(
            db,
            Buffer.from(validJson, "utf8"),
            "ok.json",
            { dryRun: true }
        );
        expect(dryRes.errors).toEqual([]);
        expect(dryRes.newCount).toBe(1);
        expect(dryRes.committedCount).toBe(0);
        expect(db.select().from(questions).all()).toHaveLength(0);
    });

    it("tracks unchanged vs updated on same external_id and preserves question_stats", () => {
        const v1 = JSON.stringify([
            {
                external_id: "UPS-1",
                topic: "Science",
                stem: "Old stem",
                option_a: "A",
                option_b: "B",
                correct_keys: "A",
            },
        ]);
        importQuestionsFromBuffer(db, Buffer.from(v1, "utf8"), "v1.json");

        // Re-importing exact same content reports unchanged and commits 0
        const sameRes = importQuestionsFromBuffer(
            db,
            Buffer.from(v1, "utf8"),
            "v1.json"
        );
        expect(sameRes.newCount).toBe(0);
        expect(sameRes.updatedCount).toBe(0);
        expect(sameRes.unchangedCount).toBe(1);
        expect(sameRes.committedCount).toBe(0);

        const q = db
            .select()
            .from(questions)
            .where(eq(questions.externalId, "UPS-1"))
            .get()!;
        db.update(questionStats)
            .set({ examAttemptsCount: 3, mistakeWeight: 4.5 })
            .where(eq(questionStats.questionId, q.id))
            .run();

        const v2 = JSON.stringify([
            {
                external_id: "UPS-1",
                topic: "Science",
                stem: "Updated stem",
                option_a: "A",
                option_b: "B",
                correct_keys: "B",
            },
        ]);
        const res2 = importQuestionsFromBuffer(
            db,
            Buffer.from(v2, "utf8"),
            "v2.json"
        );

        const updated = db
            .select()
            .from(questions)
            .where(eq(questions.id, q.id))
            .get();
        const stats = db
            .select()
            .from(questionStats)
            .where(eq(questionStats.questionId, q.id))
            .get();

        expect(res2.updatedCount).toBe(1);
        expect(res2.committedCount).toBe(1);
        expect(updated?.stem).toBe("Updated stem");
        expect(updated?.correctKeysJson).toBe('["B"]');
        expect(stats?.examAttemptsCount).toBe(3);
        expect(stats?.mistakeWeight).toBe(4.5);
    });

    it("skips duplicate question content across different external_ids in file and DB", () => {
        const firstBatch = JSON.stringify([
            {
                external_id: "SET4-001",
                topic: "Science",
                stem: "ইউরিয়া সারের প্রধান কাঁচামাল কী?",
                option_a: "প্রাকৃতিক গ্যাস",
                option_b: "চুনাপাথর",
                correct_keys: "A",
                explanation: "Page 10",
            },
            {
                external_id: "SET4-002",
                topic: "Science",
                stem: "ইউরিয়া   সারের প্রধান কাঁচামাল কী?",
                option_a: "চুনাপাথর",
                option_b: "প্রাকৃতিক গ্যাস",
                correct_keys: "B",
            },
        ]);

        const res1 = importQuestionsFromBuffer(
            db,
            Buffer.from(firstBatch, "utf8"),
            "set4.json"
        );
        expect(res1.errors).toEqual([]);
        expect(res1.committedCount).toBe(1);
        expect(res1.skippedDuplicatesCount).toBe(1);
        expect(res1.duplicateNotes[0]).toContain("SET4-002");

        const secondBatch = JSON.stringify([
            {
                external_id: "SET12-099",
                topic: "Chemistry",
                stem: "ইউরিয়া সারের প্রধান কাঁচামাল কী?",
                option_a: "প্রাকৃতিক গ্যাস",
                option_b: "চুনাপাথর",
                correct_keys: "A",
                explanation: "Page 99",
            },
            {
                external_id: "SET12-100",
                topic: "Chemistry",
                stem: "পানির রাসায়নিক সংকেত কী?",
                option_a: "H2O",
                option_b: "CO2",
                correct_keys: "A",
            },
        ]);

        const res2 = importQuestionsFromBuffer(
            db,
            Buffer.from(secondBatch, "utf8"),
            "set12.json"
        );
        expect(res2.errors).toEqual([]);
        expect(res2.committedCount).toBe(1);
        expect(res2.skippedDuplicatesCount).toBe(1);
        expect(res2.duplicateNotes[0]).toContain("SET4-001");
        expect(db.select().from(questions).all()).toHaveLength(2);
    });
});