"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
    AlertTriangle,
    ArrowLeft,
    CheckCircle2,
    Clock,
    Loader2,
    ShieldCheck,
    TrendingDown,
} from "lucide-react";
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

type ReviewFilter = "all" | "wrong" | "skipped" | "flagged" | "multi";

function formatSeconds(ms: number): string {
    return `${(ms / 1000).toFixed(1)}s`;
}

function roundTo(val: number, decimals: number): number {
    const factor = 10 ** decimals;
    const r = Math.round(val * factor) / factor;
    return r === 0 ? 0 : r;
}

export default function ResultsPage() {
    const params = useParams<{ id: string }>();
    const router = useRouter();
    const sessionId = Number(params.id);
    const isValidId = Number.isInteger(sessionId) && sessionId > 0;

    const [session, setSession] = useState<SessionDTO | null>(null);
    const [items, setItems] = useState<SessionItemDTO[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [filter, setFilter] = useState<ReviewFilter>("all");

    useEffect(() => {
        if (!isValidId) return;

        let ignore = false;

        async function loadResults() {
            try {
                const res = await fetch(`/api/sessions/${sessionId}`, {
                    cache: "no-store",
                });
                if (!res.ok) {
                    const errData = (await res.json().catch(() => ({}))) as {
                        error?: string;
                    };
                    throw new Error(errData.error ?? "Failed to load session results.");
                }

                const data = (await res.json()) as SessionResponse;
                if (ignore) return;

                if (data.session.status === "in_progress") {
                    router.replace(
                        data.session.mode === "live_exam"
                            ? `/exam/${sessionId}`
                            : `/practice/${sessionId}`
                    );
                    return;
                }

                setSession(data.session);
                setItems(data.items);
                setLoading(false);
            } catch (err) {
                if (!ignore) {
                    setError(
                        err instanceof Error ? err.message : "Could not load results."
                    );
                    setLoading(false);
                }
            }
        }

        loadResults();
        return () => {
            ignore = true;
        };
    }, [isValidId, sessionId, router]);

    const topicBreakdown = useMemo(() => {
        const map = new Map<
            string,
            {
                topicName: string;
                total: number;
                correct: number;
                wrong: number;
                skipped: number;
                netMarks: number;
            }
        >();

        for (const item of items) {
            const entry = map.get(item.topicName) ?? {
                topicName: item.topicName,
                total: 0,
                correct: 0,
                wrong: 0,
                skipped: 0,
                netMarks: 0,
            };
            entry.total++;
            if (item.outcome === "correct") entry.correct++;
            else if (item.outcome === "wrong") entry.wrong++;
            else entry.skipped++;
            entry.netMarks = roundTo(entry.netMarks + (item.marksAwarded ?? 0), 4);
            map.set(item.topicName, entry);
        }

        return Array.from(map.values()).sort((a, b) =>
            a.topicName.localeCompare(b.topicName)
        );
    }, [items]);

    const slowWrongOutliers = useMemo(() => {
        return items
            .filter((i) => i.outcome === "wrong")
            .slice()
            .sort((a, b) => b.timeSpentMs - a.timeSpentMs)
            .slice(0, 5);
    }, [items]);

    const filteredItems = useMemo(() => {
        switch (filter) {
            case "wrong":
                return items.filter((i) => i.outcome === "wrong");
            case "skipped":
                return items.filter((i) => i.outcome === "skipped");
            case "flagged":
                return items.filter((i) => i.isFlagged);
            case "multi":
                return items.filter((i) => i.questionType === "multi");
            default:
                return items;
        }
    }, [items, filter]);

    function jumpToItem(itemId: number) {
        setFilter("all");
        setTimeout(() => {
            document
                .getElementById(`review-item-${itemId}`)
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 50);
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
                    Loading Results...
                </div>
            </main>
        );
    }

    if (error || !session) {
        return (
            <main className="mx-auto max-w-3xl px-4 py-12">
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
                    {error ?? "Session not found."}
                </div>
            </main>
        );
    }

    const grossEarned = roundTo(session.totalCorrect * session.marksCorrect, 4);
    const negativeLoss = roundTo(
        session.totalWrong * session.negativePenalty,
        4
    );
    const flaggedCount = items.filter((i) => i.isFlagged).length;
    const multiCount = items.filter((i) => i.questionType === "multi").length;

    const filterTabs: Array<{ id: ReviewFilter; label: string; count: number }> = [
        { id: "all", label: "All", count: items.length },
        { id: "wrong", label: "Wrong", count: session.totalWrong },
        { id: "skipped", label: "Skipped", count: session.totalSkipped },
        { id: "flagged", label: "Flagged", count: flaggedCount },
        { id: "multi", label: "Multi-Select", count: multiCount },
    ];

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900">
            <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
                <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                                Session #{session.id} Results
                            </h1>
                            <span
                                className={`rounded-md px-2.5 py-1 text-xs font-semibold ${session.mode === "live_exam"
                                    ? "bg-slate-900 text-white"
                                    : "bg-indigo-100 text-indigo-800"
                                    }`}
                            >
                                {session.mode === "live_exam"
                                    ? "Live Exam"
                                    : "Practice (Stats Isolated)"}
                            </span>
                            {session.status === "timed_out" && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                                    <Clock className="h-3.5 w-3.5" />
                                    Timed Out
                                </span>
                            )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                            Preset: {session.presetName} • {session.actualQuestionCount}{" "}
                            questions
                            {session.submittedAt &&
                                ` • Submitted ${new Date(session.submittedAt).toLocaleString()}`}
                        </p>
                    </div>

                    <Link
                        href="/"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Back to Dashboard
                    </Link>
                </div>
            </header>

            <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
                <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <span className="text-xs font-medium text-slate-500">
                            Net Score
                        </span>
                        <p className="mt-2 text-2xl font-bold text-slate-900">
                            {session.rawScore}{" "}
                            <span className="text-sm font-normal text-slate-400">
                                / {session.maxScore}
                            </span>
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            Accuracy: <strong>{session.accuracyPct}%</strong>
                        </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                            <span>Breakdown</span>
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        </div>
                        <p className="mt-2 text-sm font-semibold text-slate-900">
                            <span className="text-emerald-600">
                                {session.totalCorrect} Correct
                            </span>{" "}
                            •{" "}
                            <span className="text-rose-600">{session.totalWrong} Wrong</span>{" "}
                            •{" "}
                            <span className="text-slate-500">
                                {session.totalSkipped} Skipped
                            </span>
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            Gross Earned: +{grossEarned} marks
                        </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                            <span>Negative-Marking Loss</span>
                            <TrendingDown className="h-4 w-4 text-rose-600" />
                        </div>
                        <p className="mt-2 text-2xl font-bold text-rose-600">
                            {negativeLoss > 0 ? `-${negativeLoss}` : "0"}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            {session.totalWrong} wrong × -{session.negativePenalty} penalty
                        </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                            <span>Mistake Memory Impact</span>
                            <ShieldCheck className="h-4 w-4 text-indigo-600" />
                        </div>
                        <p className="mt-2 text-sm font-semibold text-slate-900">
                            {session.mode === "live_exam"
                                ? "question_stats Updated"
                                : "Isolated (No Impact)"}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            {session.mode === "live_exam"
                                ? "Wrong/skipped weights boosted for Smart Mix."
                                : "Practice runs never affect Live Exam sampling."}
                        </p>
                    </div>
                </section>

                <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                        <div className="border-b border-slate-200 px-5 py-3.5">
                            <h2 className="text-sm font-semibold text-slate-900">
                                Topic Breakdown
                            </h2>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
                                    <tr>
                                        <th className="px-5 py-2.5">Topic</th>
                                        <th className="px-3 py-2.5 text-right">C / W / S</th>
                                        <th className="px-3 py-2.5 text-right">Net</th>
                                        <th className="px-5 py-2.5">Accuracy</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {topicBreakdown.map((t) => {
                                        const pct =
                                            t.total > 0 ? Math.round((t.correct / t.total) * 100) : 0;
                                        return (
                                            <tr key={t.topicName}>
                                                <td className="px-5 py-3 font-medium text-slate-900">
                                                    {t.topicName}
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums text-slate-600">
                                                    {t.correct} / {t.wrong} / {t.skipped}
                                                </td>
                                                <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-900">
                                                    {t.netMarks > 0 ? `+${t.netMarks}` : t.netMarks}
                                                </td>
                                                <td className="px-5 py-3">
                                                    <div className="flex items-center gap-2">
                                                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                                                            <div
                                                                className="h-full rounded-full bg-indigo-600"
                                                                style={{ width: `${pct}%` }}
                                                            />
                                                        </div>
                                                        <span className="tabular-nums text-slate-700">
                                                            {pct}%
                                                        </span>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
                        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                            <h2 className="text-sm font-semibold text-slate-900">
                                Slow-Wrong Time Outliers
                            </h2>
                            <AlertTriangle className="h-4 w-4 text-amber-500" />
                        </div>
                        {slowWrongOutliers.length === 0 ? (
                            <p className="p-5 text-xs text-slate-500">
                                No wrong answers in this session.
                            </p>
                        ) : (
                            <div className="divide-y divide-slate-100">
                                {slowWrongOutliers.map((item) => (
                                    <div
                                        key={item.id}
                                        className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                                    >
                                        <div className="min-w-0">
                                            <p className="font-semibold text-slate-900">
                                                Q{item.position} • {item.topicName}
                                                <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                                    {item.questionType}
                                                </span>
                                            </p>
                                            <p className="mt-0.5 truncate text-slate-500">
                                                {item.stem}
                                            </p>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-3">
                                            <span className="font-mono font-semibold text-rose-600">
                                                {formatSeconds(item.timeSpentMs)}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => jumpToItem(item.id)}
                                                className="rounded border border-slate-200 px-2 py-1 font-medium text-slate-700 hover:bg-slate-50"
                                            >
                                                Jump
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </section>

                <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-base font-semibold text-slate-900">
                            Question Review
                        </h2>
                        <div className="flex flex-wrap gap-2">
                            {filterTabs.map((tab) => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setFilter(tab.id)}
                                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${filter === tab.id
                                        ? "border-slate-900 bg-slate-900 text-white"
                                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                        }`}
                                >
                                    {tab.label} ({tab.count})
                                </button>
                            ))}
                        </div>
                    </div>

                    {filteredItems.length === 0 ? (
                        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                            No questions match the &ldquo;{filter}&rdquo; filter.
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {filteredItems.map((item) => (
                                <div
                                    key={item.id}
                                    id={`review-item-${item.id}`}
                                    className="scroll-mt-24 space-y-2"
                                >
                                    <div className="flex items-center justify-end text-[11px] font-medium text-slate-500">
                                        Time spent: {formatSeconds(item.timeSpentMs)}
                                    </div>
                                    <QuestionRenderer
                                        item={item}
                                        totalCount={items.length}
                                        readOnly
                                    />
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </main>
        </div>
    );
}