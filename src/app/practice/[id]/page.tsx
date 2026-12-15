"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Flag,
    Loader2,
    ShieldCheck,
    Sparkles,
} from "lucide-react";
import { QuestionPalette } from "@/components/QuestionPalette";
import {
    QuestionRenderer,
    type SessionDTO,
    type SessionItemDTO,
} from "@/components/QuestionRenderer";

type SessionResponse = {
    session: SessionDTO;
    items: SessionItemDTO[];
    serverNow: number;
};

type CheckResponse = {
    itemId: number;
    isRevealed: true;
    selectedKeys: string[];
    outcome: "correct" | "wrong" | "skipped";
    marksAwarded: number;
    correctKeys: string[];
    explanation: string | null;
};

export default function PracticePage() {
    const params = useParams<{ id: string }>();
    const router = useRouter();
    const sessionId = Number(params.id);
    const isValidId = Number.isInteger(sessionId) && sessionId > 0;

    const [session, setSession] = useState<SessionDTO | null>(null);
    const [items, setItems] = useState<SessionItemDTO[]>([]);
    const [currentIndex, setCurrentIndex] = useState<number>(0);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [checkingId, setCheckingId] = useState<number | null>(null);
    const [isFinishing, setIsFinishing] = useState<boolean>(false);

    const enteredAtRef = useRef<number>(0);

    useEffect(() => {
        if (!isValidId) return;

        let ignore = false;

        async function loadSession() {
            try {
                const res = await fetch(`/api/sessions/${sessionId}`, {
                    cache: "no-store",
                });
                if (!res.ok) {
                    const errData = (await res.json().catch(() => ({}))) as {
                        error?: string;
                    };
                    throw new Error(
                        errData.error ?? "Failed to load practice session."
                    );
                }

                const data = (await res.json()) as SessionResponse;
                if (ignore) return;

                if (data.session.status !== "in_progress") {
                    router.replace(`/results/${sessionId}`);
                    return;
                }

                if (data.session.mode !== "practice") {
                    router.replace(`/exam/${sessionId}`);
                    return;
                }

                setSession(data.session);
                setItems(data.items);
                enteredAtRef.current = Date.now();
                setLoading(false);
            } catch (err) {
                if (!ignore) {
                    setError(
                        err instanceof Error ? err.message : "Could not load practice."
                    );
                    setLoading(false);
                }
            }
        }

        loadSession();
        return () => {
            ignore = true;
        };
    }, [isValidId, sessionId, router]);

    const patchItem = useCallback(
        async (
            itemId: number,
            payload: {
                selectedKeys?: string[];
                isFlagged?: boolean;
                timeSpentDeltaMs?: number;
            },
            keepalive = false
        ) => {
            await fetch(`/api/sessions/${sessionId}/items/${itemId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
                keepalive,
            }).catch(() => null);
        },
        [sessionId]
    );

    const flushCurrentTimeDelta = useCallback(
        (item: SessionItemDTO | undefined, keepalive = false) => {
            if (!item || enteredAtRef.current <= 0) return;
            const now = Date.now();
            const delta = Math.max(0, now - enteredAtRef.current);
            enteredAtRef.current = now;
            if (delta >= 200) {
                void patchItem(item.id, { timeSpentDeltaMs: delta }, keepalive);
            }
        },
        [patchItem]
    );

    function handleNavigate(nextIndex: number) {
        if (
            nextIndex === currentIndex ||
            nextIndex < 0 ||
            nextIndex >= items.length
        ) {
            return;
        }
        flushCurrentTimeDelta(items[currentIndex]);
        setCurrentIndex(nextIndex);
    }

    function handleSelectKeys(nextKeys: string[]) {
        const current = items[currentIndex];
        if (!current || current.isRevealed || isFinishing) return;

        setItems((prev) =>
            prev.map((it, idx) =>
                idx === currentIndex ? { ...it, selectedKeys: nextKeys } : it
            )
        );
        void patchItem(current.id, { selectedKeys: nextKeys });
    }

    function handleSelectOptionByIndex(optionIndex: number) {
        const current = items[currentIndex];
        if (!current || current.isRevealed || isFinishing) return;
        const option = current.options[optionIndex];
        if (!option) return;

        if (current.questionType === "single") {
            handleSelectKeys([option.key]);
            return;
        }

        const next = new Set(current.selectedKeys);
        if (next.has(option.key)) next.delete(option.key);
        else next.add(option.key);
        handleSelectKeys(Array.from(next).sort());
    }

    function handleClearSelection() {
        const current = items[currentIndex];
        if (!current || current.isRevealed || current.selectedKeys.length === 0) {
            return;
        }
        handleSelectKeys([]);
    }

    function handleToggleFlag() {
        const current = items[currentIndex];
        if (!current || isFinishing) return;
        const nextFlagged = !current.isFlagged;

        setItems((prev) =>
            prev.map((it, idx) =>
                idx === currentIndex ? { ...it, isFlagged: nextFlagged } : it
            )
        );
        void patchItem(current.id, { isFlagged: nextFlagged });
    }

    async function handleCheckAnswer() {
        const current = items[currentIndex];
        if (!current || current.isRevealed || checkingId !== null) return;

        setCheckingId(current.id);
        try {
            const res = await fetch(
                `/api/sessions/${sessionId}/items/${current.id}/check`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ selectedKeys: current.selectedKeys }),
                }
            );

            if (!res.ok) return;
            const data = (await res.json()) as CheckResponse;

            setItems((prev) =>
                prev.map((it) =>
                    it.id === data.itemId
                        ? {
                            ...it,
                            isRevealed: true,
                            selectedKeys: data.selectedKeys,
                            outcome: data.outcome,
                            marksAwarded: data.marksAwarded,
                            correctKeys: data.correctKeys,
                            explanation: data.explanation,
                        }
                        : it
                )
            );
        } finally {
            setCheckingId(null);
        }
    }

    async function handleFinishPractice() {
        if (isFinishing) return;
        setIsFinishing(true);

        const current = items[currentIndex];
        if (current && enteredAtRef.current > 0) {
            const delta = Math.max(0, Date.now() - enteredAtRef.current);
            enteredAtRef.current = Date.now();
            if (delta >= 200) {
                await patchItem(current.id, { timeSpentDeltaMs: delta }, true);
            }
        }

        try {
            await fetch(`/api/sessions/${sessionId}/submit`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ reason: "completed" }),
            });
        } finally {
            router.replace(`/results/${sessionId}`);
        }
    }

    if (!isValidId) {
        return (
            <main className="mx-auto max-w-3xl px-4 py-12">
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
                    Invalid session ID.
                </div>
            </main>
        );
    }

    if (loading) {
        return (
            <main className="mx-auto max-w-6xl px-4 py-12">
                <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading Practice Session...
                </div>
            </main>
        );
    }

    if (error || !session || items.length === 0) {
        return (
            <main className="mx-auto max-w-3xl px-4 py-12">
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
                    {error ?? "No questions found in this practice session."}
                </div>
            </main>
        );
    }

    const currentItem = items[currentIndex];
    const checkedCount = items.filter((i) => i.isRevealed).length;
    const correctSoFar = items.filter((i) => i.outcome === "correct").length;

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900">
            {/* Sticky Isolation Banner */}
            <header className="sticky top-0 z-30 border-b border-indigo-200 bg-indigo-50/95 backdrop-blur">
                <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-bold text-white">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Practice Mode — Live Stats Isolated
                        </span>
                        <span className="text-xs font-medium text-indigo-900">
                            Session #{session.id} • {session.presetName}
                        </span>
                        <span className="rounded-md bg-white px-2.5 py-1 text-xs font-medium text-indigo-700 ring-1 ring-indigo-200">
                            {checkedCount}/{items.length} Checked ({correctSoFar} correct)
                        </span>
                    </div>

                    <button
                        type="button"
                        disabled={isFinishing}
                        onClick={() => void handleFinishPractice()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                    >
                        {isFinishing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <Flag className="h-3.5 w-3.5" />
                        )}
                        Finish Practice
                    </button>
                </div>
            </header>

            {/* Main Content + Sidebar Palette */}
            <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
                    <div className="lg:col-span-3">
                        <QuestionRenderer
                            item={currentItem}
                            totalCount={items.length}
                            readOnly={isFinishing}
                            onSelectKeys={handleSelectKeys}
                            onToggleFlag={handleToggleFlag}
                            onClearSelection={handleClearSelection}
                            actionSlot={
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <button
                                        type="button"
                                        disabled={currentIndex === 0}
                                        onClick={() => handleNavigate(currentIndex - 1)}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                        <ChevronLeft className="h-4 w-4" />
                                        Previous
                                    </button>

                                    <div className="flex items-center gap-2">
                                        {!currentItem.isRevealed ? (
                                            <button
                                                type="button"
                                                disabled={checkingId === currentItem.id}
                                                onClick={() => void handleCheckAnswer()}
                                                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                                            >
                                                {checkingId === currentItem.id ? (
                                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                ) : (
                                                    <Sparkles className="h-3.5 w-3.5" />
                                                )}
                                                Check Answer
                                            </button>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-600">
                                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                                Answer Locked
                                            </span>
                                        )}

                                        {currentIndex < items.length - 1 ? (
                                            <button
                                                type="button"
                                                onClick={() => handleNavigate(currentIndex + 1)}
                                                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                                            >
                                                Next
                                                <ChevronRight className="h-4 w-4" />
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                disabled={isFinishing}
                                                onClick={() => void handleFinishPractice()}
                                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                                            >
                                                Finish & Review
                                            </button>
                                        )}
                                    </div>
                                </div>
                            }
                        />
                    </div>

                    <aside className="lg:col-span-1">
                        <div className="lg:sticky lg:top-20">
                            <QuestionPalette
                                items={items}
                                currentIndex={currentIndex}
                                isLocked={currentItem.isRevealed || isFinishing}
                                onSelectIndex={handleNavigate}
                                onSelectOptionByIndex={handleSelectOptionByIndex}
                                onClearSelection={handleClearSelection}
                                onToggleFlag={handleToggleFlag}
                            />
                        </div>
                    </aside>
                </div>
            </main>
        </div>
    );
}