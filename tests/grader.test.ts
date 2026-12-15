import { describe, expect, it } from "vitest";
import {
    calculateSessionSummary,
    gradeQuestion,
    normalizeKeys,
} from "@/lib/engine/grader";

describe("normalizeKeys", () => {
    it("trims, uppercases, deduplicates, and sorts keys", () => {
        expect(normalizeKeys([" c ", "a", "C", "b", ""])).toEqual(["A", "B", "C"]);
    });
});

describe("gradeQuestion", () => {
    it("awards full marks on exact single-select match", () => {
        const res = gradeQuestion({
            selectedKeys: [" b "],
            correctKeys: ["B"],
            marksCorrect: 1,
            negativePenalty: 0.25,
        });

        expect(res.outcome).toBe("correct");
        expect(res.marksAwarded).toBe(1);
    });

    it("penalizes wrong single-select answer", () => {
        const res = gradeQuestion({
            selectedKeys: ["A"],
            correctKeys: ["B"],
            marksCorrect: 1,
            negativePenalty: 0.25,
        });

        expect(res.outcome).toBe("wrong");
        expect(res.marksAwarded).toBe(-0.25);
    });

    it("returns +0 (never -0) when negativePenalty is 0", () => {
        const res = gradeQuestion({
            selectedKeys: ["A"],
            correctKeys: ["B"],
            marksCorrect: 1,
            negativePenalty: 0,
        });

        expect(res.outcome).toBe("wrong");
        expect(Object.is(res.marksAwarded, 0)).toBe(true);
    });

    it("marks empty selection as skipped with 0 marks", () => {
        const res = gradeQuestion({
            selectedKeys: [],
            correctKeys: ["A", "C"],
            marksCorrect: 1,
            negativePenalty: 0.5,
        });

        expect(res.outcome).toBe("skipped");
        expect(res.marksAwarded).toBe(0);
    });

    it("grades multi-select order-insensitively on exact match", () => {
        const res = gradeQuestion({
            selectedKeys: ["c", "a", "c"],
            correctKeys: ["A", "C"],
            marksCorrect: 2,
            negativePenalty: 0.5,
        });

        expect(res.outcome).toBe("correct");
        expect(res.marksAwarded).toBe(2);
    });

    it("penalizes partial multi-select match (no partial credit)", () => {
        const res = gradeQuestion({
            selectedKeys: ["A"],
            correctKeys: ["A", "C"],
            marksCorrect: 1,
            negativePenalty: 0.5,
        });

        expect(res.outcome).toBe("wrong");
        expect(res.marksAwarded).toBe(-0.5);
    });

    it("penalizes superset multi-select match", () => {
        const res = gradeQuestion({
            selectedKeys: ["A", "B", "C"],
            correctKeys: ["A", "C"],
            marksCorrect: 1,
            negativePenalty: 0.25,
        });

        expect(res.outcome).toBe("wrong");
        expect(res.marksAwarded).toBe(-0.25);
    });

    it("throws on negative scoring parameters or empty correctKeys", () => {
        expect(() =>
            gradeQuestion({
                selectedKeys: ["A"],
                correctKeys: ["A"],
                marksCorrect: 1,
                negativePenalty: -0.25,
            })
        ).toThrow();

        expect(() =>
            gradeQuestion({
                selectedKeys: ["A"],
                correctKeys: [],
                marksCorrect: 1,
                negativePenalty: 0,
            })
        ).toThrow();
    });
});

describe("calculateSessionSummary", () => {
    it("computes counts, net score, max score, and accuracy without float drift", () => {
        const summary = calculateSessionSummary(
            [
                { outcome: "correct", marksAwarded: 1 },
                { outcome: "correct", marksAwarded: 1 },
                { outcome: "wrong", marksAwarded: -0.25 },
                { outcome: "wrong", marksAwarded: -0.25 },
                { outcome: "wrong", marksAwarded: -0.25 },
                { outcome: "skipped", marksAwarded: 0 },
            ],
            1
        );

        expect(summary).toEqual({
            totalCorrect: 2,
            totalWrong: 3,
            totalSkipped: 1,
            rawScore: 1.25,
            maxScore: 6,
            accuracyPct: 33.33,
        });
    });

    it("supports net negative raw scores under strict marking", () => {
        const summary = calculateSessionSummary(
            [
                { outcome: "wrong", marksAwarded: -0.5 },
                { outcome: "wrong", marksAwarded: -0.5 },
                { outcome: "skipped", marksAwarded: 0 },
            ],
            1
        );

        expect(summary.rawScore).toBe(-1);
        expect(summary.accuracyPct).toBe(0);
    });
});