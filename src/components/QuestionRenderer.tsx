"use client";

import type { ReactNode } from "react";
import {
    BookOpen,
    CheckCircle2,
    Circle,
    Flag,
    HelpCircle,
    Square,
    CheckSquare,
    XCircle,
} from "lucide-react";

export type QuestionOption = {
    key: string;
    text: string;
};

export type PassageDTO = {
    id: number;
    title: string | null;
    body: string;
    order: number | null;
};

export type SessionItemDTO = {
    id: number;
    questionId: number;
    position: number;
    sourceBucket:
    | "unseen_standalone"
    | "unseen_passage"
    | "mistake_review"
    | "random_fill";
    renderGroupId: string | null;
    topicId: number;
    topicName: string;
    passage: PassageDTO | null;
    questionType: "single" | "multi";
    stem: string;
    options: QuestionOption[];
    selectedKeys: string[];
    isFlagged: boolean;
    isRevealed: boolean;
    timeSpentMs: number;
    answeredAt: number | null;
    correctKeys: string[] | null;
    explanation: string | null;
    outcome: "correct" | "wrong" | "skipped" | null;
    marksAwarded: number | null;
};

export type SessionDTO = {
    id: number;
    mode: "live_exam" | "practice";
    status: "in_progress" | "completed" | "timed_out" | "abandoned";
    presetName: string;
    marksCorrect: number;
    negativePenalty: number;
    targetQuestionCount: number;
    actualQuestionCount: number;
    durationSec: number | null;
    startedAt: number;
    expiresAt: number | null;
    submittedAt: number | null;
    totalCorrect: number;
    totalWrong: number;
    totalSkipped: number;
    rawScore: number;
    maxScore: number;
    accuracyPct: number;
};

type QuestionRendererProps = {
    item: SessionItemDTO;
    totalCount: number;
    readOnly?: boolean;
    onSelectKeys?: (nextKeys: string[]) => void;
    onToggleFlag?: () => void;
    onClearSelection?: () => void;
    actionSlot?: ReactNode;
};

const BUCKET_LABELS: Record<SessionItemDTO["sourceBucket"], string> = {
    mistake_review: "Mistake Review",
    unseen_passage: "Unseen Passage",
    unseen_standalone: "Unseen",
    random_fill: "Bank Review",
};

export function QuestionRenderer({
    item,
    totalCount,
    readOnly = false,
    onSelectKeys,
    onToggleFlag,
    onClearSelection,
    actionSlot,
}: QuestionRendererProps) {
    const isLocked = readOnly || item.isRevealed;
    const selectedSet = new Set(item.selectedKeys);
    const correctSet = new Set(item.correctKeys ?? []);
    const showFeedback = item.correctKeys !== null;

    function handleOptionClick(key: string) {
        if (isLocked || !onSelectKeys) return;

        if (item.questionType === "single") {
            onSelectKeys([key]);
            return;
        }

        const next = new Set(item.selectedKeys);
        if (next.has(key)) {
            next.delete(key);
        } else {
            next.add(key);
        }
        onSelectKeys(Array.from(next).sort());
    }

    const questionCard = (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white">
                        Q{item.position} / {totalCount}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                        {item.topicName}
                    </span>
                    <span
                        className={`rounded-md px-2.5 py-1 text-xs font-medium ${item.questionType === "multi"
                            ? "bg-purple-50 text-purple-700 ring-1 ring-purple-200"
                            : "bg-sky-50 text-sky-700 ring-1 ring-sky-200"
                            }`}
                    >
                        {item.questionType === "multi"
                            ? "Multi-Select (All-or-Nothing)"
                            : "Single Select"}
                    </span>
                    <span className="rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-500 ring-1 ring-slate-200">
                        {BUCKET_LABELS[item.sourceBucket]}
                    </span>
                </div>

                <div className="flex items-center gap-2">
                    {!isLocked && item.selectedKeys.length > 0 && onClearSelection && (
                        <button
                            type="button"
                            onClick={onClearSelection}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                        >
                            Clear (C)
                        </button>
                    )}
                    {onToggleFlag && (
                        <button
                            type="button"
                            onClick={onToggleFlag}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${item.isFlagged
                                ? "border-amber-300 bg-amber-50 text-amber-800"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                }`}
                        >
                            <Flag
                                className={`h-3.5 w-3.5 ${item.isFlagged ? "fill-amber-400 text-amber-500" : ""
                                    }`}
                            />
                            {item.isFlagged ? "Flagged (F)" : "Flag (F)"}
                        </button>
                    )}
                </div>
            </div>

            <p className="mb-6 whitespace-pre-line text-base leading-relaxed font-medium text-slate-900">
                {item.stem}
            </p>

            <div className="space-y-3">
                {item.options.map((opt, idx) => {
                    const isSelected = selectedSet.has(opt.key);
                    const isCorrect = correctSet.has(opt.key);

                    let cardClass =
                        "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50";
                    if (showFeedback) {
                        if (isCorrect) {
                            cardClass = "border-emerald-400 bg-emerald-50/70";
                        } else if (isSelected && !isCorrect) {
                            cardClass = "border-rose-400 bg-rose-50/70";
                        } else {
                            cardClass = "border-slate-200 bg-slate-50/40 opacity-75";
                        }
                    } else if (isSelected) {
                        cardClass =
                            "border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600";
                    }

                    return (
                        <button
                            key={opt.key}
                            type="button"
                            disabled={isLocked}
                            onClick={() => handleOptionClick(opt.key)}
                            className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition ${cardClass} ${isLocked ? "cursor-default" : "cursor-pointer"
                                }`}
                        >
                            <div className="mt-0.5 shrink-0">
                                {item.questionType === "single" ? (
                                    <Circle
                                        className={`h-5 w-5 ${isSelected
                                            ? "fill-indigo-600 text-indigo-600"
                                            : "text-slate-400"
                                            }`}
                                    />
                                ) : isSelected ? (
                                    <CheckSquare className="h-5 w-5 text-indigo-600" />
                                ) : (
                                    <Square className="h-5 w-5 text-slate-400" />
                                )}
                            </div>

                            <div className="flex-1 text-sm leading-relaxed text-slate-800">
                                <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded bg-slate-100 text-xs font-bold text-slate-700">
                                    {opt.key}
                                </span>
                                <span>{opt.text}</span>
                            </div>

                            <div className="ml-2 flex shrink-0 items-center gap-2">
                                {!isLocked && idx < 5 && (
                                    <span className="hidden rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-400 sm:inline">
                                        {idx + 1}
                                    </span>
                                )}
                                {showFeedback && isCorrect && (
                                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                                )}
                                {showFeedback && isSelected && !isCorrect && (
                                    <XCircle className="h-5 w-5 text-rose-600" />
                                )}
                            </div>
                        </button>
                    );
                })}
            </div>

            {showFeedback && (
                <div
                    className={`mt-6 rounded-xl border p-4 ${item.outcome === "correct"
                        ? "border-emerald-200 bg-emerald-50/70"
                        : item.outcome === "wrong"
                            ? "border-rose-200 bg-rose-50/70"
                            : "border-slate-200 bg-slate-50"
                        }`}
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                            {item.outcome === "correct" ? (
                                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            ) : item.outcome === "wrong" ? (
                                <XCircle className="h-4 w-4 text-rose-600" />
                            ) : (
                                <HelpCircle className="h-4 w-4 text-slate-500" />
                            )}
                            <span className="capitalize text-slate-900">
                                {item.outcome ?? "Graded"}
                            </span>
                            <span className="text-slate-600">
                                — Correct Answer: {item.correctKeys?.join(", ")}
                            </span>
                        </div>
                        {item.marksAwarded !== null && (
                            <span
                                className={`rounded-md px-2 py-0.5 text-xs font-bold ${item.marksAwarded > 0
                                    ? "bg-emerald-100 text-emerald-800"
                                    : item.marksAwarded < 0
                                        ? "bg-rose-100 text-rose-800"
                                        : "bg-slate-200 text-slate-700"
                                    }`}
                            >
                                {item.marksAwarded > 0
                                    ? `+${item.marksAwarded}`
                                    : item.marksAwarded}{" "}
                                marks
                            </span>
                        )}
                    </div>
                    {item.explanation && (
                        <p className="mt-2 text-sm leading-relaxed text-slate-700">
                            {item.explanation}
                        </p>
                    )}
                </div>
            )}

            {actionSlot && (
                <div className="mt-6 border-t border-slate-100 pt-4">{actionSlot}</div>
            )}
        </div>
    );

    if (!item.passage) {
        return <div className="mx-auto w-full max-w-3xl">{questionCard}</div>;
    }

    return (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-6 shadow-sm lg:sticky lg:top-20 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                        <BookOpen className="h-4 w-4 text-indigo-600" />
                        <span>{item.passage.title || "Reading Passage"}</span>
                    </div>
                    {item.sourceBucket === "mistake_review" ? (
                        <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                            Solo Mistake Review
                        </span>
                    ) : (
                        item.passage.order !== null && (
                            <span className="rounded bg-indigo-100 px-2 py-0.5 text-[11px] font-medium text-indigo-800">
                                Passage Item #{item.passage.order}
                            </span>
                        )
                    )}
                </div>
                <div className="whitespace-pre-line text-sm leading-7 text-slate-700">
                    {item.passage.body}
                </div>
            </div>

            <div>{questionCard}</div>
        </div>
    );
}