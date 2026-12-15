"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  History,
  Layers,
  Play,
  ShieldCheck,
  Target,
} from "lucide-react";

type Preset = {
  id: number;
  name: string;
  marksCorrect: number;
  negativePenalty: number;
  isDefault: number;
};

type OverviewResponse = {
  kpis: {
    totalActiveQuestions: number;
    unseenCount: number;
    activeMistakesCount: number;
    completedLiveExams: number;
    averageAccuracyPct: number | null;
  };
  activeSessions: Array<{
    id: number;
    mode: "live_exam" | "practice";
    presetName: string;
    actualQuestionCount: number;
    durationSec: number | null;
    startedAt: number;
    expiresAt: number | null;
    answeredCount: number;
  }>;
  recentSessions: Array<{
    id: number;
    mode: "live_exam" | "practice";
    status: "completed" | "timed_out";
    presetName: string;
    actualQuestionCount: number;
    rawScore: number;
    maxScore: number;
    accuracyPct: number;
    submittedAt: number | null;
  }>;
  topics: Array<{
    id: number;
    name: string;
    totalQuestions: number;
    unseenCount: number;
    mistakeCount: number;
    totalAttempts: number;
    totalCorrect: number;
    totalWrong: number;
    accuracyPct: number | null;
  }>;
};

export default function DashboardPage() {
  const router = useRouter();
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [mode, setMode] = useState<"live_exam" | "practice">("live_exam");
  const [presetId, setPresetId] = useState<number>(1);
  const [targetQuestionCount, setTargetQuestionCount] = useState<number>(25);
  const [durationMin, setDurationMin] = useState<number>(30);
  const [mistakeRatio, setMistakeRatio] = useState<number>(0.25);
  const [selectedTopicIds, setSelectedTopicIds] = useState<number[]>([]);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;

    async function load() {
      try {
        const [ovRes, prRes] = await Promise.all([
          fetch("/api/analytics/overview", { cache: "no-store" }),
          fetch("/api/presets", { cache: "no-store" }),
        ]);

        if (!ovRes.ok || !prRes.ok) {
          throw new Error("Failed to load dashboard data.");
        }

        const ovData = (await ovRes.json()) as OverviewResponse;
        const prData = (await prRes.json()) as { presets: Preset[] };

        if (ignore) return;
        setOverview(ovData);
        setPresets(prData.presets);

        const defaultPreset =
          prData.presets.find((p) => p.isDefault === 1) ?? prData.presets[0];
        if (defaultPreset) {
          setPresetId(defaultPreset.id);
        }
        setLoadError(null);
      } catch (err) {
        if (!ignore) {
          setLoadError(
            err instanceof Error ? err.message : "Failed to load dashboard."
          );
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    }

    load();
    return () => {
      ignore = true;
    };
  }, []);

  function toggleTopic(topicId: number) {
    setSelectedTopicIds((prev) =>
      prev.includes(topicId)
        ? prev.filter((id) => id !== topicId)
        : [...prev, topicId]
    );
  }

  async function handleLaunch(e: FormEvent) {
    e.preventDefault();
    setLaunchError(null);
    setLaunching(true);

    try {
      const payload = {
        mode,
        presetId,
        targetQuestionCount,
        mistakeRatio,
        topicIds: selectedTopicIds.length > 0 ? selectedTopicIds : undefined,
        durationMin: mode === "live_exam" ? durationMin : undefined,
      };

      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        session?: { id: number; mode: "live_exam" | "practice" };
        error?: string;
      };

      if (!res.ok || !data.session) {
        throw new Error(data.error ?? "Failed to create session.");
      }

      const targetPath =
        data.session.mode === "live_exam"
          ? `/exam/${data.session.id}`
          : `/practice/${data.session.id}`;
      router.push(targetPath);
    } catch (err) {
      setLaunchError(
        err instanceof Error ? err.message : "Could not launch session."
      );
      setLaunching(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-10">
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading exam bank analytics...
        </div>
      </main>
    );
  }

  if (loadError || !overview) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-10">
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
          {loadError ?? "Unable to load overview."}
        </div>
      </main>
    );
  }

  const { kpis, activeSessions, recentSessions, topics } = overview;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              MCQ Live Exam & Practice Engine
            </h1>
            <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
              Local SQLite-backed Smart Mix sampler with strict timing and
              isolated practice.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">
              Active Bank: {kpis.totalActiveQuestions.toLocaleString()} MCQs
            </div>
            <Link
              href="/history"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <History className="h-3.5 w-3.5" />
              History
            </Link>
            <Link
              href="/questions"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Manage Questions & Import
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
        {activeSessions.length > 0 && (
          <section className="space-y-3">
            {activeSessions.map((session) => {
              const href =
                session.mode === "live_exam"
                  ? `/exam/${session.id}`
                  : `/practice/${session.id}`;
              return (
                <div
                  key={session.id}
                  className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 shadow-sm ${session.mode === "live_exam"
                    ? "border-amber-300 bg-amber-50"
                    : "border-indigo-200 bg-indigo-50"
                    }`}
                >
                  <div className="flex items-start gap-3">
                    {session.mode === "live_exam" ? (
                      <Clock className="mt-0.5 h-5 w-5 text-amber-700" />
                    ) : (
                      <BookOpenCheck className="mt-0.5 h-5 w-5 text-indigo-700" />
                    )}
                    <div>
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <span>
                          In-Progress{" "}
                          {session.mode === "live_exam"
                            ? "Live Exam"
                            : "Practice Session"}{" "}
                          #{session.id}
                        </span>
                        <span className="rounded bg-white/80 px-2 py-0.5 text-xs font-medium text-slate-700">
                          {session.presetName}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {session.answeredCount} / {session.actualQuestionCount}{" "}
                        answered
                        {session.expiresAt !== null &&
                          ` • Deadline: ${new Date(session.expiresAt).toLocaleTimeString()}`}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={href}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                  >
                    Resume Session
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              );
            })}
          </section>
        )}

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Unseen Remaining</span>
              <Layers className="h-4 w-4 text-sky-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {kpis.unseenCount.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              of {kpis.totalActiveQuestions.toLocaleString()} active MCQs
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Active Mistake Pool</span>
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {kpis.activeMistakesCount.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Weighted questions (weight &gt; 0)
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Live Exams Completed</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {kpis.completedLiveExams}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Practice runs kept isolated
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Avg Live Accuracy</span>
              <Target className="h-4 w-4 text-indigo-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {kpis.averageAccuracyPct !== null
                ? `${kpis.averageAccuracyPct}%`
                : "—"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Across finalized live exams
            </p>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleLaunch}
            className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <h2 className="text-base font-semibold text-slate-900">
                Launch New Session
              </h2>
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Atomic passage packing enabled
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setMode("live_exam")}
                className={`rounded-xl border p-3.5 text-left transition ${mode === "live_exam"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Clock className="h-4 w-4" />
                  Live Exam
                </div>
                <p
                  className={`mt-1 text-xs ${mode === "live_exam" ? "text-slate-300" : "text-slate-500"
                    }`}
                >
                  Strict server timer, auto-submit, updates mistake memory.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode("practice")}
                className={`rounded-xl border p-3.5 text-left transition ${mode === "practice"
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <BookOpenCheck className="h-4 w-4" />
                  Practice Mode
                </div>
                <p
                  className={`mt-1 text-xs ${mode === "practice" ? "text-indigo-100" : "text-slate-500"
                    }`}
                >
                  Untimed, instant per-question check, zero impact on live
                  stats.
                </p>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Scoring Preset
                </label>
                <select
                  value={presetId}
                  onChange={(e) => setPresetId(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Target Questions
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={targetQuestionCount}
                  onChange={(e) =>
                    setTargetQuestionCount(
                      Math.max(1, Math.min(500, Number(e.target.value) || 1))
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <div className="mt-1.5 flex gap-1.5">
                  {[10, 25, 50, 100].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setTargetQuestionCount(n)}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${targetQuestionCount === n
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              {mode === "live_exam" ? (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Duration (Minutes)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={durationMin}
                    onChange={(e) =>
                      setDurationMin(
                        Math.max(1, Math.min(600, Number(e.target.value) || 1))
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  <div className="mt-1.5 flex gap-1.5">
                    {[15, 30, 60, 90].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDurationMin(m)}
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${durationMin === m
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                      >
                        {m}m
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Timer
                  </label>
                  <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500">
                    Untimed
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Sampler Mix
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  { label: "Smart Mix (25% Mistakes)", value: 0.25 },
                  { label: "Unseen Focus (0% Mistakes)", value: 0 },
                  { label: "Mistake Drill (100% Mistakes)", value: 1 },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMistakeRatio(opt.value)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${mistakeRatio === opt.value
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">
                  Topic Filter{" "}
                  <span className="text-slate-400">
                    ({selectedTopicIds.length === 0
                      ? "All topics"
                      : `${selectedTopicIds.length} selected`}
                    )
                  </span>
                </label>
                {selectedTopicIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedTopicIds([])}
                    className="text-xs font-medium text-indigo-600 hover:underline"
                  >
                    Reset to all
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {topics.map((t) => {
                  const active = selectedTopicIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleTopic(t.id)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition ${active
                        ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                    >
                      {t.name} ({t.totalQuestions})
                    </button>
                  );
                })}
              </div>
            </div>

            {launchError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {launchError}
              </div>
            )}

            <button
              type="submit"
              disabled={launching || kpis.totalActiveQuestions === 0}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {launching
                ? "Preparing Session..."
                : mode === "live_exam"
                  ? "Start Live Exam"
                  : "Start Practice Session"}
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-slate-400" />
                <h2 className="text-base font-semibold text-slate-900">
                  Recent Results
                </h2>
              </div>
              <Link
                href="/history"
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                View all
              </Link>
            </div>

            {recentSessions.length === 0 ? (
              <p className="text-xs leading-relaxed text-slate-500">
                No finalized sessions yet. Complete a Live Exam or Practice
                session to inspect detailed score breakdowns here.
              </p>
            ) : (
              <div className="space-y-3">
                {recentSessions.map((s) => (
                  <Link
                    key={s.id}
                    href={`/results/${s.id}`}
                    className="block rounded-lg border border-slate-200 p-3 transition hover:border-slate-300 hover:bg-slate-50"
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                      <span>
                        #{s.id} •{" "}
                        {s.mode === "live_exam" ? "Live Exam" : "Practice"}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${s.status === "timed_out"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-emerald-100 text-emerald-800"
                          }`}
                      >
                        {s.status.replace("_", " ")}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-xs text-slate-600">
                      <span>
                        Score: <strong>{s.rawScore}</strong> / {s.maxScore}
                      </span>
                      <span>{s.accuracyPct}% acc</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-semibold text-slate-900">
              Topic Mastery Breakdown
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Tracks Live Exam accuracy and mistake weight backlog per topic.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-6 py-3">Topic</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Unseen</th>
                  <th className="px-4 py-3 text-right">Mistakes</th>
                  <th className="px-4 py-3 text-right">Attempts</th>
                  <th className="px-6 py-3">Live Accuracy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topics.map((t) => {
                  const pct = t.accuracyPct ?? 0;
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/60">
                      <td className="px-6 py-3.5 font-medium text-slate-900">
                        {t.name}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-700">
                        {t.totalQuestions}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-700">
                        {t.unseenCount}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums">
                        {t.mistakeCount > 0 ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                            {t.mistakeCount}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-700">
                        {t.totalAttempts}
                      </td>
                      <td className="px-6 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full transition-all ${t.accuracyPct === null
                                ? "bg-slate-200"
                                : pct >= 75
                                  ? "bg-emerald-500"
                                  : pct >= 50
                                    ? "bg-amber-500"
                                    : "bg-rose-500"
                                }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="w-12 text-xs font-semibold tabular-nums text-slate-700">
                            {t.accuracyPct !== null
                              ? `${t.accuracyPct}%`
                              : "—"}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}