import {
    index,
    integer,
    real,
    sqliteTable,
    text,
    uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const topics = sqliteTable("topics", {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull().unique(),
});

export const passages = sqliteTable("passages", {
    id: integer("id").primaryKey({ autoIncrement: true }),
    externalId: text("external_id").notNull().unique(),
    title: text("title"),
    body: text("body").notNull(),
    createdAt: integer("created_at").notNull(),
});

export const questions = sqliteTable(
    "questions",
    {
        id: integer("id").primaryKey({ autoIncrement: true }),
        externalId: text("external_id").notNull().unique(),
        contentHash: text("content_hash").notNull(),
        topicId: integer("topic_id")
            .notNull()
            .references(() => topics.id),
        passageId: integer("passage_id").references(() => passages.id),
        passageOrder: integer("passage_order"),
        questionType: text("question_type", { enum: ["single", "multi"] }).notNull(),
        stem: text("stem").notNull(),
        optionsJson: text("options_json").notNull(),
        correctKeysJson: text("correct_keys_json").notNull(),
        explanation: text("explanation"),
        isActive: integer("is_active").notNull().default(1),
        createdAt: integer("created_at").notNull(),
        updatedAt: integer("updated_at").notNull(),
    },
    (table) => [
        index("idx_questions_topic_active").on(table.topicId, table.isActive),
        index("idx_questions_passage").on(table.passageId, table.passageOrder),
    ]
);

export const questionStats = sqliteTable(
    "question_stats",
    {
        questionId: integer("question_id")
            .primaryKey()
            .references(() => questions.id, { onDelete: "cascade" }),
        examAttemptsCount: integer("exam_attempts_count").notNull().default(0),
        examCorrectCount: integer("exam_correct_count").notNull().default(0),
        examWrongCount: integer("exam_wrong_count").notNull().default(0),
        examSkippedCount: integer("exam_skipped_count").notNull().default(0),
        consecutiveCorrect: integer("consecutive_correct").notNull().default(0),
        mistakeWeight: real("mistake_weight").notNull().default(0),
        lastExamAt: integer("last_exam_at"),
    },
    (table) => [
        index("idx_stats_mistake_weight").on(table.mistakeWeight),
    ]
);

export const scoringPresets = sqliteTable("scoring_presets", {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull().unique(),
    marksCorrect: real("marks_correct").notNull(),
    negativePenalty: real("negative_penalty").notNull(),
    isDefault: integer("is_default").notNull().default(0),
});

export const examSessions = sqliteTable("exam_sessions", {
    id: integer("id").primaryKey({ autoIncrement: true }),
    mode: text("mode", { enum: ["live_exam", "practice"] }).notNull(),
    status: text("status", {
        enum: ["in_progress", "completed", "timed_out", "abandoned"],
    })
        .notNull()
        .default("in_progress"),
    presetName: text("preset_name").notNull(),
    marksCorrect: real("marks_correct").notNull(),
    negativePenalty: real("negative_penalty").notNull(),
    targetQuestionCount: integer("target_question_count").notNull(),
    actualQuestionCount: integer("actual_question_count").notNull(),
    durationSec: integer("duration_sec"),
    startedAt: integer("started_at").notNull(),
    expiresAt: integer("expires_at"),
    submittedAt: integer("submitted_at"),
    totalCorrect: integer("total_correct").notNull().default(0),
    totalWrong: integer("total_wrong").notNull().default(0),
    totalSkipped: integer("total_skipped").notNull().default(0),
    rawScore: real("raw_score").notNull().default(0),
    maxScore: real("max_score").notNull().default(0),
    accuracyPct: real("accuracy_pct").notNull().default(0),
});

export const sessionItems = sqliteTable(
    "session_items",
    {
        id: integer("id").primaryKey({ autoIncrement: true }),
        sessionId: integer("session_id")
            .notNull()
            .references(() => examSessions.id, { onDelete: "cascade" }),
        questionId: integer("question_id")
            .notNull()
            .references(() => questions.id),
        position: integer("position").notNull(),
        sourceBucket: text("source_bucket", {
            enum: ["unseen_standalone", "unseen_passage", "mistake_review", "random_fill"],
        }).notNull(),
        renderGroupId: text("render_group_id"),
        selectedKeysJson: text("selected_keys_json").notNull().default("[]"),
        isFlagged: integer("is_flagged").notNull().default(0),
        isRevealed: integer("is_revealed").notNull().default(0),
        outcome: text("outcome", { enum: ["correct", "wrong", "skipped"] }),
        marksAwarded: real("marks_awarded"),
        timeSpentMs: integer("time_spent_ms").notNull().default(0),
        answeredAt: integer("answered_at"),
    },
    (table) => [
        uniqueIndex("uq_session_question").on(table.sessionId, table.questionId),
        uniqueIndex("uq_session_position").on(table.sessionId, table.position),
    ]
);