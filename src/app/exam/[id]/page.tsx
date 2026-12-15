"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
    AlertCircle,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Loader2,
    Send,
} from "lucide-react";
import { ExamTimer } from "@/components/ExamTimer";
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

export default function LiveExamPage() {
    const params = useParams<{ id: string }>();
    const router = useRouter();
    const sessionId = Number(params.id);
    const isValidId = Number.isInteger(sessionId) && sessionId > 0;

    const [session, setSession] = useState<SessionDTO | null>(null);
    const [items, setItems] = useState<SessionItemDTO[]>([]);
    const [serverNow, setServerNow] = useState<number>(0);
    const [currentIndex, setCurrentIndex] = useState<number>(0);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [saveState, setSaveState] = useState<
        "idle" | "saving" | "saved" | "error"
    >("idle");
    const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

    const enteredAtRef = useRef<number>(0);
    const submittingRef = useRef<boolean>(false);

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
                    throw new Error(errData.error ?? "Failed to load exam session.");
                }

                const data = (await res.json()) as SessionResponse;
                if (ignore) return;

                if (data.session.status !== "in_progress") {
                    router.replace(`/results/${sessionId}`);
                    return;
                }

                if (data.session.mode !== "live_exam") {
                    router.replace(`/practice/${sessionId}`);
                    return;
                }

                setSession(data.session);
                setItems(data.items);
                setServerNow(data.serverNow);
                enteredAtRef.current = Date.now();
                setLoading(false);
            } catch (err) {
                if (!ignore) {
                    setError(
                        err instanceof Error ? err.message : "Could not load exam."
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
            setSaveState("saving");
            try {
                const res = await fetch(
                    `/api/sessions/${sessionId}/items/${itemId}`,
                    {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(payload),
                        keepalive,
                    }
                );

                if (res.status === 409) {
                    router.replace(`/results/${sessionId}`);
                    return;
                }

                if (!res.ok) {
                    setSaveState("error");
                    return;
                }

                setSaveState("saved");
            } catch {
                setSaveState("error");
            }
        },
        [sessionId, router]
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
        if (!current || submittingRef.current) return;

        setItems((prev) =>
            prev.map((it, idx) =>
                idx === currentIndex ? { ...it, selectedKeys: nextKeys } : it
            )
        );
        void patchItem(current.id, { selectedKeys: nextKeys });
    }

    function handleSelectOptionByIndex(optionIndex: number) {
        const current = items[currentIndex];
        if (!current || submittingRef.current) return;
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
        if (!current || current.selectedKeys.length === 0) return;
        handleSelectKeys([]);
    }

    function handleToggleFlag() {
        const current = items[currentIndex];
        if (!current || submittingRef.current) return;
        const nextFlagged = !current.isFlagged;

        setItems((prev) =>
            prev.map((it, idx) =>
                idx === currentIndex ? { ...it, isFlagged: nextFlagged } : it
            )
        );
        void patchItem(current.id, { isFlagged: nextFlagged });
    }

    const submitExam = useCallback(
        async (reason: "completed" | "timed_out") => {
            if (submittingRef.current) return;
            submittingRef.current = true;
            setIsSubmitting(true);
            setShowSubmitModal(false);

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
                    body: JSON.stringify({ reason }),
                });
            } finally {
                router.replace(`/results/${sessionId}`);
            }
        },
        [items, currentIndex, patchItem, sessionId, router]
    );

    const handleTimeout = useCallback(() => {
        void submitExam("timed_out");
    }, [submitExam]);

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
                    Loading Live Exam...
                </div>
            </main>
        );
    }

    if (error || !session || items.length === 0) {
        return (
            <main className="mx-auto max-w-3xl px-4 py-12">
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
                    {error ?? "No questions found in this exam."}
                </div>
            </main>
        );
    }

    const currentItem = items[currentIndex];
    const answeredCount = items.filter((i) => i.selectedKeys.length > 0).length;
    const flaggedCount = items.filter((i) => i.isFlagged).length;
    const unansweredCount = items.length - answeredCount;

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900">
            {/* Sticky Exam Header */}
            <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
                <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-bold text-white">
                            LIVE EXAM #{session.id}
                        </span>
                        <span className="text-xs font-medium text-slate-600">
                            {session.presetName}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                            {saveState === "saving" && (
                                <>
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                                    Saving...
                                </>
                            )}
                            {saveState === "saved" && (
                                <>
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                    Saved
                                </>
                            )}
                            {saveState === "error" && (
                                <>
                                    <AlertCircle className="h-3.5 w-3.5 text-rose-600" />
                                    Save failed
                                </>
                            )}
                        </span>
                    </div>

                    <div className="flex items-center gap-3">
                        {session.expiresAt !== null && (
                            <ExamTimer
                                expiresAt={session.expiresAt}
                                serverNow={serverNow}
                                onExpire={handleTimeout}
                            />
                        )}
                        <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => setShowSubmitModal(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                        >
                            <Send className="h-3.5 w-3.5" />
                            Submit Exam
                        </button>
                    </div>
                </div>
            </header>

            {/* Main Content + Sidebar Palette */}
            <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
                    <div className="lg:col-span-3">
                        <QuestionRenderer
                            item={currentItem}
                            totalCount={items.length}
                            readOnly={isSubmitting}
                            onSelectKeys={handleSelectKeys}
                            onToggleFlag={handleToggleFlag}
                            onClearSelection={handleClearSelection}
                            actionSlot={
                                <div className="flex items-center justify-between">
                                    <button
                                        type="button"
                                        disabled={currentIndex === 0}
                                        onClick={() => handleNavigate(currentIndex - 1)}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                        <ChevronLeft className="h-4 w-4" />
                                        Previous
                                    </button>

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
                                            onClick={() => setShowSubmitModal(true)}
                                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
                                        >
                                            Review & Submit
                                            <Send className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>
                            }
                        />
                    </div>

                    <aside className="lg:col-span-1">
                        <div className="lg:sticky lg:top-20">
                            <QuestionPalette
                                items={items}
                                currentIndex={currentIndex}
                                isLocked={isSubmitting}
                                onSelectIndex={handleNavigate}
                                onSelectOptionByIndex={handleSelectOptionByIndex}
                                onClearSelection={handleClearSelection}
                                onToggleFlag={handleToggleFlag}
                            />
                        </div>
                    </aside>
                </div>
            </main>

            {/* Submit Confirmation Modal */}
            {showSubmitModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
                    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
                        <h2 className="text-lg font-bold text-slate-900">
                            Submit Live Exam?
                        </h2>
                        <p className="mt-1 text-xs text-slate-600">
                            Submitting grades all responses immediately and updates your
                            mistake-review memory.
                        </p>

                        <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                            <div className="rounded-lg bg-indigo-50 p-3">
                                <p className="text-lg font-bold text-indigo-700">
                                    {answeredCount}
                                </p>
                                <p className="text-[11px] font-medium text-indigo-600">
                                    Answered
                                </p>
                            </div>
                            <div className="rounded-lg bg-amber-50 p-3">
                                <p className="text-lg font-bold text-amber-700">
                                    {flaggedCount}
                                </p>
                                <p className="text-[11px] font-medium text-amber-600">
                                    Flagged
                                </p>
                            </div>
                            <div className="rounded-lg bg-slate-100 p-3">
                                <p className="text-lg font-bold text-slate-700">
                                    {unansweredCount}
                                </p>
                                <p className="text-[11px] font-medium text-slate-500">
                                    Skipped (0 pts)
                                </p>
                            </div>
                        </div>

                        <div className="mt-6 flex justify-end gap-3">
                            <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => setShowSubmitModal(false)}
                                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                                Return to Exam
                            </button>
                            <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => void submitExam("completed")}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                                {isSubmitting && (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                )}
                                Confirm & Submit
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}