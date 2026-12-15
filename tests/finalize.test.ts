import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { createDbConnection, type AppDb } from "@/db/client";
import {
    examSessions,
    questions,
    questionStats,
    sessionItems,
    topics,
} from "@/db/schema";
import {
    finalizeAllExpiredLiveExams,
    finalizeIfExpired,
    finalizeSession,
} from "@/lib/engine/finalize";
import { computeNextQuestionStats } from "@/lib/engine/stats";

function createFullTestSchema(sqlite: Database.Database) {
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
    CREATE TABLE scoring_presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      marks_correct REAL NOT NULL,
      negative_penalty REAL NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE exam_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mode TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'in_progress',
      preset_name TEXT NOT NULL,
      marks_correct REAL NOT NULL,
      negative_penalty REAL NOT NULL,
      target_question_count INTEGER NOT NULL,
      actual_question_count INTEGER NOT NULL,
      duration_sec INTEGER,
      started_at INTEGER NOT NULL,
      expires_at INTEGER,
      submitted_at INTEGER,
      total_correct INTEGER NOT NULL DEFAULT 0,
      total_wrong INTEGER NOT NULL DEFAULT 0,
      total_skipped INTEGER NOT NULL DEFAULT 0,
      raw_score REAL NOT NULL DEFAULT 0,
      max_score REAL NOT NULL DEFAULT 0,
      accuracy_pct REAL NOT NULL DEFAULT 0
    );
    CREATE TABLE session_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES questions(id),
      position INTEGER NOT NULL,
      source_bucket TEXT NOT NULL,
      render_group_id TEXT,
      selected_keys_json TEXT NOT NULL DEFAULT '[]',
      is_flagged INTEGER NOT NULL DEFAULT 0,
      is_revealed INTEGER NOT NULL DEFAULT 0,
      outcome TEXT,
      marks_awarded REAL,
      time_spent_ms INTEGER NOT NULL DEFAULT 0,
      answered_at INTEGER
    );
    CREATE UNIQUE INDEX uq_session_question ON session_items(session_id, question_id);
    CREATE UNIQUE INDEX uq_session_position ON session_items(session_id, position);
  `);
}

function seedQuestions(
    db: AppDb,
    items: Array<{
        externalId: string;
        correctKeys: string[];
        initialWeight?: number;
        initialConsecutive?: number;
    }>
): number[] {
    const topic = db
        .insert(topics)
        .values({ name: "Core" })
        .returning({ id: topics.id })
        .get();

    return items.map((item) => {
        const q = db
            .insert(questions)
            .values({
                externalId: item.externalId,
                contentHash: "hash",
                topicId: topic.id,
                questionType: item.correctKeys.length > 1 ? "multi" : "single",
                stem: `Stem ${item.externalId}`,
                optionsJson: '[{"key":"A","text":"1"},{"key":"B","text":"2"},{"key":"C","text":"3"}]',
                correctKeysJson: JSON.stringify(item.correctKeys),
                createdAt: 1000,
                updatedAt: 1000,
            })
            .returning({ id: questions.id })
            .get();

        db.insert(questionStats)
            .values({
                questionId: q.id,
                mistakeWeight: item.initialWeight ?? 0,
                consecutiveCorrect: item.initialConsecutive ?? 0,
            })
            .run();

        return q.id;
    });
}

function createSessionWithItems(
    db: AppDb,
    params: {
        mode: "live_exam" | "practice";
        startedAt: number;
        expiresAt: number | null;
        marksCorrect?: number;
        negativePenalty?: number;
        items: Array<{ questionId: number; selectedKeys: string[] }>;
    }
): number {
    const session = db
        .insert(examSessions)
        .values({
            mode: params.mode,
            status: "in_progress",
            presetName: "Moderate (+1 / -0.25)",
            marksCorrect: params.marksCorrect ?? 1.0,
            negativePenalty: params.negativePenalty ?? 0.25,
            targetQuestionCount: params.items.length,
            actualQuestionCount: params.items.length,
            durationSec: params.expiresAt ? 600 : null,
            startedAt: params.startedAt,
            expiresAt: params.expiresAt,
        })
        .returning({ id: examSessions.id })
        .get();

    params.items.forEach((item, idx) => {
        db.insert(sessionItems)
            .values({
                sessionId: session.id,
                questionId: item.questionId,
                position: idx + 1,
                sourceBucket: "unseen_standalone",
                selectedKeysJson: JSON.stringify(item.selectedKeys),
            })
            .run();
    });

    return session.id;
}

describe("computeNextQuestionStats", () => {
    it("caps mistake_weight at 10.0 and clears after 2 consecutive corrects", () => {
        const t = 5000;
        const base = {
            examAttemptsCount: 1,
            examCorrectCount: 0,
            examWrongCount: 1,
            examSkippedCount: 0,
            consecutiveCorrect: 0,
            mistakeWeight: 9.0,
            lastExamAt: 1000,
        };

        const capped = computeNextQuestionStats(base, "wrong", t);
        expect(capped.mistakeWeight).toBe(10.0);
        expect(capped.consecutiveCorrect).toBe(0);

        const halved = computeNextQuestionStats(
            { ...base, mistakeWeight: 4.0 },
            "correct",
            t
        );
        expect(halved.mistakeWeight).toBe(2.0);
        expect(halved.consecutiveCorrect).toBe(1);

        const cleared = computeNextQuestionStats(halved, "correct", t + 1000);
        expect(cleared.mistakeWeight).toBe(0.0);
        expect(cleared.consecutiveCorrect).toBe(2);
    });
});

describe("finalizeSession & lazy timeout guard", () => {
    let sqlite: Database.Database;
    let db: AppDb;
    const START = 1_700_000_000_000;
    const EXPIRES = START + 600_000;

    beforeEach(() => {
        const conn = createDbConnection(":memory:");
        sqlite = conn.sqlite;
        db = conn.db;
        createFullTestSchema(sqlite);
    });

    afterEach(() => {
        sqlite.close();
    });

    it("grades Live Exam, updates session summary, and mutates question_stats", () => {
        const [qCorrect, qWrong, qSkipped, qDecay] = seedQuestions(db, [
            { externalId: "Q1", correctKeys: ["A"] },
            { externalId: "Q2", correctKeys: ["A", "C"], initialWeight: 2.0 },
            { externalId: "Q3", correctKeys: ["B"], initialWeight: 1.0 },
            { externalId: "Q4", correctKeys: ["C"], initialWeight: 4.0 },
        ]);

        const sessionId = createSessionWithItems(db, {
            mode: "live_exam",
            startedAt: START,
            expiresAt: EXPIRES,
            items: [
                { questionId: qCorrect, selectedKeys: ["A"] },
                { questionId: qWrong, selectedKeys: ["A"] }, // partial multi -> wrong
                { questionId: qSkipped, selectedKeys: [] },
                { questionId: qDecay, selectedKeys: ["C"] }, // 1st correct -> halves 4.0 to 2.0
            ],
        });

        const submitTime = START + 120_000;
        const res = finalizeSession(db, sessionId, { nowMs: submitTime });

        expect(res.alreadyFinalized).toBe(false);
        expect(res.session.status).toBe("completed");
        expect(res.session.totalCorrect).toBe(2);
        expect(res.session.totalWrong).toBe(1);
        expect(res.session.totalSkipped).toBe(1);
        expect(res.session.rawScore).toBe(1.75);
        expect(res.session.maxScore).toBe(4);
        expect(res.session.accuracyPct).toBe(50);

        const wrongStats = db
            .select()
            .from(questionStats)
            .where(eq(questionStats.questionId, qWrong))
            .get();
        expect(wrongStats?.examAttemptsCount).toBe(1);
        expect(wrongStats?.examWrongCount).toBe(1);
        expect(wrongStats?.mistakeWeight).toBe(4.0);
        expect(wrongStats?.lastExamAt).toBe(submitTime);

        const skippedStats = db
            .select()
            .from(questionStats)
            .where(eq(questionStats.questionId, qSkipped))
            .get();
        expect(skippedStats?.examSkippedCount).toBe(1);
        expect(skippedStats?.mistakeWeight).toBe(2.0);

        const decayStats = db
            .select()
            .from(questionStats)
            .where(eq(questionStats.questionId, qDecay))
            .get();
        expect(decayStats?.consecutiveCorrect).toBe(1);
        expect(decayStats?.mistakeWeight).toBe(2.0);
    });

    it("strictly isolates Practice mode from mutating question_stats", () => {
        const [q1, q2] = seedQuestions(db, [
            { externalId: "P1", correctKeys: ["A"], initialWeight: 3.0 },
            { externalId: "P2", correctKeys: ["B"], initialWeight: 0.0 },
        ]);

        const sessionId = createSessionWithItems(db, {
            mode: "practice",
            startedAt: START,
            expiresAt: null,
            items: [
                { questionId: q1, selectedKeys: ["A"] },
                { questionId: q2, selectedKeys: ["A"] }, // wrong
            ],
        });

        const res = finalizeSession(db, sessionId, { nowMs: START + 30_000 });
        expect(res.session.status).toBe("completed");
        expect(res.session.rawScore).toBe(0.75);

        const s1 = db
            .select()
            .from(questionStats)
            .where(eq(questionStats.questionId, q1))
            .get();
        const s2 = db
            .select()
            .from(questionStats)
            .where(eq(questionStats.questionId, q2))
            .get();

        expect(s1?.examAttemptsCount).toBe(0);
        expect(s1?.mistakeWeight).toBe(3.0);
        expect(s1?.lastExamAt).toBeNull();
        expect(s2?.examAttemptsCount).toBe(0);
        expect(s2?.mistakeWeight).toBe(0.0);
    });

    it("is idempotent on repeated finalizeSession calls", () => {
        const [q1] = seedQuestions(db, [{ externalId: "IDEM-1", correctKeys: ["A"] }]);
        const sessionId = createSessionWithItems(db, {
            mode: "live_exam",
            startedAt: START,
            expiresAt: EXPIRES,
            items: [{ questionId: q1, selectedKeys: ["B"] }],
        });

        const first = finalizeSession(db, sessionId, { nowMs: START + 10_000 });
        const second = finalizeSession(db, sessionId, { nowMs: START + 20_000 });

        expect(first.alreadyFinalized).toBe(false);
        expect(second.alreadyFinalized).toBe(true);
        expect(second.session.submittedAt).toBe(START + 10_000);

        const stats = db
            .select()
            .from(questionStats)
            .where(eq(questionStats.questionId, q1))
            .get();
        expect(stats?.examAttemptsCount).toBe(1);
        expect(stats?.mistakeWeight).toBe(2.0);
    });

    it("auto-finalizes expired Live Exams as timed_out respecting graceMs", () => {
        const [q1] = seedQuestions(db, [{ externalId: "EXP-1", correctKeys: ["A"] }]);
        const sessionId = createSessionWithItems(db, {
            mode: "live_exam",
            startedAt: START,
            expiresAt: EXPIRES,
            items: [{ questionId: q1, selectedKeys: ["A"] }],
        });

        // Within 2000ms grace period -> still in_progress for PATCH writes
        const withinGrace = finalizeIfExpired(db, sessionId, EXPIRES + 1500, 2000);
        expect(withinGrace.expired).toBe(false);
        expect(withinGrace.session.status).toBe("in_progress");

        // With graceMs = 0 (reads/Dashboard) -> expires immediately as timed_out
        const afterExpiry = finalizeIfExpired(db, sessionId, EXPIRES + 1500, 0);
        expect(afterExpiry.expired).toBe(true);
        expect(afterExpiry.session.status).toBe("timed_out");
        expect(afterExpiry.session.submittedAt).toBe(EXPIRES);
        expect(afterExpiry.session.totalCorrect).toBe(1);

        // Sweeper handles abandoned sessions past expiresAt
        const session2 = createSessionWithItems(db, {
            mode: "live_exam",
            startedAt: START,
            expiresAt: EXPIRES,
            items: [{ questionId: q1, selectedKeys: [] }],
        });
        const swept = finalizeAllExpiredLiveExams(db, EXPIRES + 5000);
        expect(swept).toBe(1);

        const s2Row = db
            .select()
            .from(examSessions)
            .where(eq(examSessions.id, session2))
            .get();
        expect(s2Row?.status).toBe("timed_out");
    });
});