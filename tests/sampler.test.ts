import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type Database from "better-sqlite3";
import { createDbConnection, type AppDb } from "@/db/client";
import { passages, questions, questionStats, topics } from "@/db/schema";
import { sampleSessionQuestions } from "@/lib/engine/sampler";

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

function makeSeededRng(seed = 42): () => number {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

function seedTopic(db: AppDb, name: string): number {
    return db
        .insert(topics)
        .values({ name })
        .returning({ id: topics.id })
        .get().id;
}

function seedPassage(db: AppDb, externalId: string): number {
    return db
        .insert(passages)
        .values({
            externalId,
            title: `Title ${externalId}`,
            body: `Body for ${externalId}`,
            createdAt: 1000,
        })
        .returning({ id: passages.id })
        .get().id;
}

function seedQuestion(
    db: AppDb,
    params: {
        externalId: string;
        topicId: number;
        passageId?: number | null;
        passageOrder?: number | null;
        isActive?: number;
        attempts?: number;
        mistakeWeight?: number;
        lastExamAt?: number | null;
    }
): number {
    const q = db
        .insert(questions)
        .values({
            externalId: params.externalId,
            contentHash: "hash",
            topicId: params.topicId,
            passageId: params.passageId ?? null,
            passageOrder: params.passageOrder ?? null,
            questionType: "single",
            stem: `Stem ${params.externalId}`,
            optionsJson: '[{"key":"A","text":"1"},{"key":"B","text":"2"}]',
            correctKeysJson: '["A"]',
            explanation: null,
            isActive: params.isActive ?? 1,
            createdAt: 1000,
            updatedAt: 1000,
        })
        .returning({ id: questions.id })
        .get();

    db.insert(questionStats)
        .values({
            questionId: q.id,
            examAttemptsCount: params.attempts ?? 0,
            mistakeWeight: params.mistakeWeight ?? 0,
            lastExamAt: params.lastExamAt ?? null,
        })
        .run();

    return q.id;
}

describe("sampleSessionQuestions", () => {
    let sqlite: Database.Database;
    let db: AppDb;
    const NOW = 1_700_000_000_000;
    const HOUR = 60 * 60 * 1000;

    beforeEach(() => {
        const conn = createDbConnection(":memory:");
        sqlite = conn.sqlite;
        db = conn.db;
        createTestSchema(sqlite);
    });

    afterEach(() => {
        sqlite.close();
    });

    it("samples 25% mistakes with bias toward higher mistake_weight", () => {
        const topicId = seedTopic(db, "Algorithms");

        const heavyIds = new Set<number>();
        for (let i = 0; i < 2; i++) {
            heavyIds.add(
                seedQuestion(db, {
                    externalId: `HEAVY-${i}`,
                    topicId,
                    attempts: 2,
                    mistakeWeight: 10.0,
                    lastExamAt: NOW - 24 * HOUR,
                })
            );
        }

        for (let i = 0; i < 6; i++) {
            seedQuestion(db, {
                externalId: `LIGHT-${i}`,
                topicId,
                attempts: 1,
                mistakeWeight: 0.5,
                lastExamAt: NOW - 24 * HOUR,
            });
        }

        for (let i = 0; i < 20; i++) {
            seedQuestion(db, { externalId: `UNSEEN-${i}`, topicId });
        }

        const rng = makeSeededRng(123);
        let heavyPicks = 0;
        const runs = 40;

        for (let r = 0; r < runs; r++) {
            const result = sampleSessionQuestions(db, {
                targetCount: 20,
                nowMs: NOW,
                rng,
            });

            expect(result).toHaveLength(20);
            const mistakeItems = result.filter(
                (item) => item.sourceBucket === "mistake_review"
            );
            expect(mistakeItems).toHaveLength(5);

            for (const item of mistakeItems) {
                if (heavyIds.has(item.questionId)) heavyPicks++;
            }
        }

        // With weight 10 vs 0.5, heavy items should appear in most runs
        expect(heavyPicks).toBeGreaterThan(runs * 1.4);
    });

    it("enforces 18-hour cooldown on mistakes unless non-cooldown pool is too small", () => {
        const topicId = seedTopic(db, "Databases");

        const oldIds = new Set<number>();
        for (let i = 0; i < 5; i++) {
            oldIds.add(
                seedQuestion(db, {
                    externalId: `OLD-${i}`,
                    topicId,
                    attempts: 1,
                    mistakeWeight: 2.0,
                    lastExamAt: NOW - 20 * HOUR,
                })
            );
        }

        const recentIds = new Set<number>();
        for (let i = 0; i < 5; i++) {
            recentIds.add(
                seedQuestion(db, {
                    externalId: `RECENT-${i}`,
                    topicId,
                    attempts: 1,
                    mistakeWeight: 8.0,
                    lastExamAt: NOW - 2 * HOUR,
                })
            );
        }

        for (let i = 0; i < 20; i++) {
            seedQuestion(db, { externalId: `UNSEEN-${i}`, topicId });
        }

        // Target 20 -> 5 mistakes needed, and 5 old mistakes exist -> recent must be excluded
        const strictResult = sampleSessionQuestions(db, {
            targetCount: 20,
            nowMs: NOW,
            rng: makeSeededRng(7),
        });
        const strictMistakes = strictResult.filter(
            (i) => i.sourceBucket === "mistake_review"
        );
        expect(strictMistakes).toHaveLength(5);
        expect(strictMistakes.every((i) => oldIds.has(i.questionId))).toBe(true);

        // Target 28 -> 7 mistakes needed, only 5 old exist -> must top up with 2 recent mistakes
        const fallbackResult = sampleSessionQuestions(db, {
            targetCount: 28,
            nowMs: NOW,
            rng: makeSeededRng(7),
        });
        const fallbackMistakes = fallbackResult.filter(
            (i) => i.sourceBucket === "mistake_review"
        );
        expect(fallbackMistakes).toHaveLength(7);
        expect(
            fallbackMistakes.filter((i) => recentIds.has(i.questionId))
        ).toHaveLength(2);
    });

    it("reviews passage-linked mistakes solo with renderGroupId = null", () => {
        const topicId = seedTopic(db, "Networking");
        const passageId = seedPassage(db, "P-SOLO");

        const missedPassageQ = seedQuestion(db, {
            externalId: "P-SOLO-Q1",
            topicId,
            passageId,
            passageOrder: 1,
            attempts: 1,
            mistakeWeight: 4.0,
            lastExamAt: NOW - 24 * HOUR,
        });

        // Sibling questions of the same passage were already answered correctly
        for (let order = 2; order <= 4; order++) {
            seedQuestion(db, {
                externalId: `P-SOLO-Q${order}`,
                topicId,
                passageId,
                passageOrder: order,
                attempts: 1,
                mistakeWeight: 0,
                lastExamAt: NOW - 24 * HOUR,
            });
        }

        for (let i = 0; i < 5; i++) {
            seedQuestion(db, { externalId: `U-${i}`, topicId });
        }

        const result = sampleSessionQuestions(db, {
            targetCount: 4,
            nowMs: NOW,
            rng: makeSeededRng(99),
        });

        const reviewItem = result.find((i) => i.questionId === missedPassageQ);
        expect(reviewItem).toBeDefined();
        expect(reviewItem?.sourceBucket).toBe("mistake_review");
        expect(reviewItem?.renderGroupId).toBeNull();
    });

    it("packs unseen passages atomically in passage_order ASC within overflowTolerance = 2", () => {
        const topicId = seedTopic(db, "OS");
        const p1 = seedPassage(db, "P1");
        const p2 = seedPassage(db, "P2");

        // Seed in reverse order (3, 2, 1) to verify internal sorting
        const p1Ids: number[] = [];
        for (const order of [3, 2, 1]) {
            const id = seedQuestion(db, {
                externalId: `P1-Q${order}`,
                topicId,
                passageId: p1,
                passageOrder: order,
            });
            p1Ids[order - 1] = id;
        }

        // 7 standalone unseen items + 1 passage of 3 + 1 passage of 5 (oversized at 10+2)
        for (let i = 0; i < 7; i++) {
            seedQuestion(db, { externalId: `SOLO-${i}`, topicId });
        }
        for (let order = 1; order <= 5; order++) {
            seedQuestion(db, {
                externalId: `P2-Q${order}`,
                topicId,
                passageId: p2,
                passageOrder: order,
            });
        }

        // With target=10 and overflowTolerance=2, 7 solo + 3-item passage = 10 or
        // 5-item passage + 7 solo skipped if overflow > 12; never splits p1 or p2.
        const result = sampleSessionQuestions(db, {
            targetCount: 10,
            mistakeRatio: 0,
            overflowTolerance: 2,
            nowMs: NOW,
            rng: makeSeededRng(5),
        });

        expect(result.length).toBeLessThanOrEqual(12);
        expect(result.map((r) => r.position)).toEqual(
            result.map((_, idx) => idx + 1)
        );

        const p1Slice = result.filter((r) => r.renderGroupId === `p_${p1}`);
        if (p1Slice.length > 0) {
            expect(p1Slice.map((r) => r.questionId)).toEqual(p1Ids);
            const startPos = p1Slice[0].position;
            expect(p1Slice.map((r) => r.position)).toEqual([
                startPos,
                startPos + 1,
                startPos + 2,
            ]);
        }

        const p2Slice = result.filter((r) => r.renderGroupId === `p_${p2}`);
        expect(p2Slice.length === 0 || p2Slice.length === 5).toBe(true);
    });

    it("falls back to random_fill ordered by oldest last_exam_at when unseen pool is exhausted", () => {
        const topicId = seedTopic(db, "System Design");

        const oldest = seedQuestion(db, {
            externalId: "OLDEST",
            topicId,
            attempts: 2,
            mistakeWeight: 0,
            lastExamAt: NOW - 100 * HOUR,
        });
        const middle = seedQuestion(db, {
            externalId: "MIDDLE",
            topicId,
            attempts: 2,
            mistakeWeight: 0,
            lastExamAt: NOW - 50 * HOUR,
        });
        seedQuestion(db, {
            externalId: "NEWEST",
            topicId,
            attempts: 2,
            mistakeWeight: 0,
            lastExamAt: NOW - 5 * HOUR,
        });

        const result = sampleSessionQuestions(db, {
            targetCount: 2,
            nowMs: NOW,
            rng: makeSeededRng(1),
        });

        expect(result).toHaveLength(2);
        expect(result.every((r) => r.sourceBucket === "random_fill")).toBe(true);
        const pickedIds = new Set(result.map((r) => r.questionId));
        expect(pickedIds).toEqual(new Set([oldest, middle]));
    });

    it("filters by topicIds, ignores inactive questions, and avoids duplicates", () => {
        const t1 = seedTopic(db, "Topic A");
        const t2 = seedTopic(db, "Topic B");

        const qA1 = seedQuestion(db, { externalId: "A1", topicId: t1 });
        const qA2 = seedQuestion(db, { externalId: "A2", topicId: t1 });
        seedQuestion(db, { externalId: "A-INACTIVE", topicId: t1, isActive: 0 });
        seedQuestion(db, { externalId: "B1", topicId: t2 });

        const result = sampleSessionQuestions(db, {
            targetCount: 10,
            topicIds: [t1],
            nowMs: NOW,
            rng: makeSeededRng(11),
        });

        expect(result.map((r) => r.questionId).sort()).toEqual([qA1, qA2].sort());
    });
});