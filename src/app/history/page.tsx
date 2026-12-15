"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
    ArrowLeft,
    ArrowRight,
    ChevronLeft,
    ChevronRight,
    Clock,
    History,
    Loader2,
} from "lucide-react";
import type { SessionDTO } from "@/components/QuestionRenderer";

type SessionsListResponse = {
    sessions: SessionDTO[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
};

export default function HistoryPage() {
    const [sessions, setSessions] = useState<SessionDTO[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [modeFilter, setModeFilter] = useState("all");
    const [statusFilter, setStatusFilter] = useState("all");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let ignore = false;

        async function loadHistory() {
            const params = new URLSearchParams({
                page: String(page),
                pageSize: "20",
                mode: modeFilter,
                status: statusFilter,
            });

            try {
                const res = await fetch(`/api/sessions?${params.toString()}`, {
                    cache: "no-store",
                });
                if (!res.ok) {
                    throw new Error("Failed to load exam history.");
                }
                const data = (await res.json()) as SessionsListResponse;
                if (ignore) return;

                setSessions(data.sessions);
                setTotal(data.total);
                setTotalPages(data.totalPages);
                setError(null);
            } catch (err) {
                if (!ignore) {
                    setError(
                        err instanceof Error ? err.message : "Could not load history."
                    );
                }
            } finally {
                if (!ignore) setLoading(false);
            }
        }

        loadHistory();
        return () => {
            ignore = true;
        };
    }, [page, modeFilter, statusFilter]);

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900">
            <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
                <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
                    <div className="flex items-center gap-2.5">
                        <History className="h-5 w-5 text-slate-800" />
                        <div>
                            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                                Exam & Practice History
                            </h1>
                            <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
                                Browse and filter every past Live Exam and Practice session.
                            </p>
                        </div>
                    </div>

                    <Link
                        href="/"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Back to Dashboard
                    </Link>
                </div>
            </header>

            <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
                <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center gap-3">
                        <select
                            value={modeFilter}
                            onChange={(e) => {
                                setPage(1);
                                setModeFilter(e.target.value);
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
                        >
                            <option value="all">All Modes</option>
                            <option value="live_exam">Live Exam Only</option>
                            <option value="practice">Practice Only</option>
                        </select>

                        <select
                            value={statusFilter}
                            onChange={(e) => {
                                setPage(1);
                                setStatusFilter(e.target.value);
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
                        >
                            <option value="all">All Statuses</option>
                            <option value="completed">Completed</option>
                            <option value="timed_out">Timed Out</option>
                            <option value="in_progress">In Progress</option>
                        </select>
                    </div>

                    <span className="text-xs font-medium text-slate-500">
                        Total: <strong className="text-slate-900">{total}</strong>{" "}
                        session(s)
                    </span>
                </section>

                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                    {loading ? (
                        <div className="flex items-center justify-center gap-2 p-8 text-xs text-slate-500">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Loading sessions...
                        </div>
                    ) : error ? (
                        <div className="p-6 text-xs text-rose-700">{error}</div>
                    ) : sessions.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                            No sessions match the selected filters.
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 font-semibold uppercase tracking-wider text-slate-500">
                                    <tr>
                                        <th className="px-5 py-3">Session</th>
                                        <th className="px-4 py-3">Mode</th>
                                        <th className="px-4 py-3">Status</th>
                                        <th className="px-4 py-3">Preset</th>
                                        <th className="px-4 py-3 text-right">C / W / S</th>
                                        <th className="px-4 py-3 text-right">Score</th>
                                        <th className="px-4 py-3 text-right">Accuracy</th>
                                        <th className="px-4 py-3">Date</th>
                                        <th className="px-5 py-3 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {sessions.map((s) => {
                                        const isOpen = s.status === "in_progress";
                                        const href = isOpen
                                            ? s.mode === "live_exam"
                                                ? `/exam/${s.id}`
                                                : `/practice/${s.id}`
                                            : `/results/${s.id}`;
                                        const timestamp = s.submittedAt ?? s.startedAt;

                                        return (
                                            <tr key={s.id} className="hover:bg-slate-50/70">
                                                <td className="px-5 py-3.5 font-mono font-bold text-slate-900">
                                                    #{s.id}
                                                </td>
                                                <td className="px-4 py-3.5">
                                                    <span
                                                        className={`rounded px-2 py-0.5 text-[11px] font-semibold ${s.mode === "live_exam"
                                                            ? "bg-slate-900 text-white"
                                                            : "bg-indigo-100 text-indigo-800"
                                                            }`}
                                                    >
                                                        {s.mode === "live_exam" ? "Live Exam" : "Practice"}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3.5">
                                                    <span
                                                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${s.status === "timed_out"
                                                            ? "bg-amber-100 text-amber-800"
                                                            : s.status === "in_progress"
                                                                ? "bg-sky-100 text-sky-800"
                                                                : "bg-emerald-100 text-emerald-800"
                                                            }`}
                                                    >
                                                        {s.status === "timed_out" && (
                                                            <Clock className="h-3 w-3" />
                                                        )}
                                                        {s.status.replace("_", " ")}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3.5 text-slate-700">
                                                    {s.presetName}
                                                </td>
                                                <td className="px-4 py-3.5 text-right tabular-nums text-slate-600">
                                                    {isOpen
                                                        ? `— / ${s.actualQuestionCount} Qs`
                                                        : `${s.totalCorrect} / ${s.totalWrong} / ${s.totalSkipped}`}
                                                </td>
                                                <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900">
                                                    {isOpen ? "—" : `${s.rawScore} / ${s.maxScore}`}
                                                </td>
                                                <td className="px-4 py-3.5 text-right tabular-nums text-slate-700">
                                                    {isOpen ? "—" : `${s.accuracyPct}%`}
                                                </td>
                                                <td className="px-4 py-3.5 text-slate-500">
                                                    {new Date(timestamp).toLocaleString()}
                                                </td>
                                                <td className="px-5 py-3.5 text-right">
                                                    <Link
                                                        href={href}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                                                    >
                                                        {isOpen ? "Resume" : "Results"}
                                                        <ArrowRight className="h-3 w-3" />
                                                    </Link>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {totalPages > 1 && (
                        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-3">
                            <button
                                type="button"
                                disabled={page <= 1}
                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                                <ChevronLeft className="h-3.5 w-3.5" />
                                Previous
                            </button>
                            <span className="text-xs text-slate-500">
                                Page {page} of {totalPages}
                            </span>
                            <button
                                type="button"
                                disabled={page >= totalPages}
                                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                                Next
                                <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    )}
                </section>
            </main>
        </div>
    );
}