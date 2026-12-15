"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
    Archive,
    ArchiveRestore,
    ArrowLeft,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    FileSpreadsheet,
    Loader2,
    Pencil,
    Plus,
    Search,
    Trash2,
    Upload,
    X,
    XCircle,
} from "lucide-react";

type OptionItem = {
    key: string;
    text: string;
};

type QuestionRow = {
    id: number;
    externalId: string;
    topicId: number;
    topicName: string;
    passageId: number | null;
    passageOrder: number | null;
    questionType: "single" | "multi";
    stem: string;
    options: OptionItem[];
    correctKeys: string[];
    explanation: string | null;
    isActive: boolean;
    updatedAt: number;
    examAttemptsCount: number;
    mistakeWeight: number;
};

type TopicOption = {
    id: number;
    name: string;
};

type ImportSummary = {
    filename: string;
    totalParsed: number;
    validCount: number;
    newCount: number;
    updatedCount: number;
    unchangedCount: number;
    singleCount: number;
    multiCount: number;
    topicsCount: number;
    passagesCount: number;
    skippedDuplicatesCount: number;
    duplicateNotes: string[];
    committedCount: number;
    dryRun: boolean;
    errors: string[];
};

type QuestionsResponse = {
    items: QuestionRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    topics: TopicOption[];
};

export default function QuestionsManagerPage() {
    const [items, setItems] = useState<QuestionRow[]>([]);
    const [topics, setTopics] = useState<TopicOption[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [loading, setLoading] = useState(true);
    const [listError, setListError] = useState<string | null>(null);
    const [actionBanner, setActionBanner] = useState<string | null>(null);

    const [searchInput, setSearchInput] = useState("");
    const [appliedQuery, setAppliedQuery] = useState("");
    const [topicFilter, setTopicFilter] = useState("all");
    const [statusFilter, setStatusFilter] = useState("all");
    const [typeFilter, setTypeFilter] = useState("all");
    const [refreshTick, setRefreshTick] = useState(0);

    // Multi-select bulk action state
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [runningBulk, setRunningBulk] = useState(false);

    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [previewSummary, setPreviewSummary] = useState<ImportSummary | null>(
        null
    );
    const [importError, setImportError] = useState<string | null>(null);
    const [validatingFile, setValidatingFile] = useState(false);
    const [committingFile, setCommittingFile] = useState(false);

    const [editingItem, setEditingItem] = useState<QuestionRow | null>(null);
    const [editTopicName, setEditTopicName] = useState("");
    const [editType, setEditType] = useState<"single" | "multi">("single");
    const [editStem, setEditStem] = useState("");
    const [editOptions, setEditOptions] = useState<OptionItem[]>([]);
    const [editCorrectKeys, setEditCorrectKeys] = useState<string[]>([]);
    const [editExplanation, setEditExplanation] = useState("");
    const [editError, setEditError] = useState<string | null>(null);
    const [savingEdit, setSavingEdit] = useState(false);

    useEffect(() => {
        let ignore = false;

        async function fetchQuestions() {
            const params = new URLSearchParams({
                page: String(page),
                pageSize: "25",
                status: statusFilter,
                type: typeFilter,
                topicId: topicFilter,
            });
            if (appliedQuery.length > 0) {
                params.set("q", appliedQuery);
            }

            try {
                const res = await fetch(`/api/questions?${params.toString()}`, {
                    cache: "no-store",
                });
                if (!res.ok) {
                    throw new Error("Failed to load questions.");
                }
                const data = (await res.json()) as QuestionsResponse;
                if (ignore) return;

                setItems(data.items);
                setTopics(data.topics);
                setTotal(data.total);
                setTotalPages(data.totalPages);
                setListError(null);
            } catch (err) {
                if (!ignore) {
                    setListError(
                        err instanceof Error ? err.message : "Could not load questions."
                    );
                }
            } finally {
                if (!ignore) setLoading(false);
            }
        }

        fetchQuestions();
        return () => {
            ignore = true;
        };
    }, [page, appliedQuery, topicFilter, statusFilter, typeFilter, refreshTick]);

    const runImport = useCallback(async (file: File, dryRun: boolean) => {
        if (dryRun) {
            setValidatingFile(true);
            setPreviewSummary(null);
        } else {
            setCommittingFile(true);
        }
        setImportError(null);
        setActionBanner(null);

        try {
            const formData = new FormData();
            formData.append("file", file);
            formData.append("dryRun", dryRun ? "true" : "false");

            const res = await fetch("/api/questions/import", {
                method: "POST",
                body: formData,
            });
            const data = (await res.json()) as {
                summary?: ImportSummary;
                error?: string;
            };

            if (!res.ok) {
                if (data.summary) setPreviewSummary(data.summary);
                throw new Error(data.error ?? "Import failed.");
            }

            if (data.summary) {
                setPreviewSummary(data.summary);
                if (!dryRun) {
                    const dupNote =
                        data.summary.skippedDuplicatesCount > 0
                            ? `, skipped ${data.summary.skippedDuplicatesCount} duplicate(s)`
                            : "";
                    const unchangedNote =
                        data.summary.unchangedCount > 0
                            ? `, ${data.summary.unchangedCount} unchanged`
                            : "";
                    setActionBanner(
                        `Committed ${data.summary.committedCount} question(s) from ${data.summary.filename}${unchangedNote}${dupNote}.`
                    );
                    setSelectedIds([]);
                    setPage(1);
                    setRefreshTick((t) => t + 1);
                }
            }
        } catch (err) {
            setImportError(
                err instanceof Error ? err.message : "Failed to process file."
            );
        } finally {
            setValidatingFile(false);
            setCommittingFile(false);
        }
    }, []);

    function handleFileSelected(file: File | null) {
        setSelectedFile(file);
        setPreviewSummary(null);
        setImportError(null);
        if (file) {
            void runImport(file, true);
        }
    }

    function handleSearchSubmit(e: FormEvent) {
        e.preventDefault();
        setSelectedIds([]);
        setPage(1);
        setAppliedQuery(searchInput.trim());
    }

    function toggleSelectOne(id: number) {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
    }

    const allOnPageSelected =
        items.length > 0 && items.every((item) => selectedIds.includes(item.id));

    function toggleSelectAllOnPage() {
        if (allOnPageSelected) {
            const pageIdSet = new Set(items.map((i) => i.id));
            setSelectedIds((prev) => prev.filter((id) => !pageIdSet.has(id)));
        } else {
            setSelectedIds((prev) =>
                Array.from(new Set([...prev, ...items.map((i) => i.id)]))
            );
        }
    }

    async function handleBulkAction(action: "delete" | "archive" | "restore") {
        if (selectedIds.length === 0 || runningBulk) return;

        if (action === "delete") {
            const confirmed = window.confirm(
                `Permanently delete ${selectedIds.length} selected question(s)? Questions used in past sessions will be skipped.`
            );
            if (!confirmed) return;
        }

        setRunningBulk(true);
        setActionBanner(null);

        try {
            const res = await fetch("/api/questions/bulk", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action, ids: selectedIds }),
            });

            const data = (await res.json().catch(() => ({}))) as {
                error?: string;
                deletedCount?: number;
                blockedCount?: number;
                updatedCount?: number;
            };

            if (!res.ok) {
                setActionBanner(data.error ?? "Bulk action failed.");
                return;
            }

            if (action === "delete") {
                const deleted = data.deletedCount ?? 0;
                const blocked = data.blockedCount ?? 0;
                setActionBanner(
                    blocked > 0
                        ? `Deleted ${deleted} question(s). ${blocked} skipped because they appear in past sessions (archive them instead).`
                        : `Permanently deleted ${deleted} question(s).`
                );
            } else {
                setActionBanner(
                    `${action === "archive" ? "Archived" : "Restored"} ${data.updatedCount ?? 0} question(s).`
                );
            }

            setSelectedIds([]);
            setRefreshTick((t) => t + 1);
        } finally {
            setRunningBulk(false);
        }
    }

    async function handleToggleActive(item: QuestionRow) {
        setActionBanner(null);
        const res = await fetch(`/api/questions/${item.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ isActive: !item.isActive }),
        });
        if (res.ok) {
            setActionBanner(
                `${item.externalId} ${item.isActive ? "archived" : "restored"}.`
            );
            setRefreshTick((t) => t + 1);
        }
    }

    async function handleDelete(item: QuestionRow) {
        setActionBanner(null);
        const confirmed = window.confirm(
            `Permanently delete "${item.externalId}"? This cannot be undone.`
        );
        if (!confirmed) return;

        const res = await fetch(`/api/questions/${item.id}`, {
            method: "DELETE",
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };

        if (!res.ok) {
            setActionBanner(data.error ?? "Could not delete question.");
            return;
        }

        setSelectedIds((prev) => prev.filter((id) => id !== item.id));
        setActionBanner(`Deleted ${item.externalId}.`);
        setRefreshTick((t) => t + 1);
    }

    function openEditModal(item: QuestionRow) {
        setEditingItem(item);
        setEditTopicName(item.topicName);
        setEditType(item.questionType);
        setEditStem(item.stem);
        setEditOptions(item.options.map((o) => ({ ...o })));
        setEditCorrectKeys([...item.correctKeys]);
        setEditExplanation(item.explanation ?? "");
        setEditError(null);
    }

    function toggleEditCorrectKey(key: string) {
        if (editType === "single") {
            setEditCorrectKeys([key]);
            return;
        }
        setEditCorrectKeys((prev) =>
            prev.includes(key)
                ? prev.filter((k) => k !== key)
                : [...prev, key].sort()
        );
    }

    function addEditOption() {
        const nextLetter = String.fromCharCode(65 + editOptions.length);
        if (editOptions.length >= 6) return;
        setEditOptions((prev) => [...prev, { key: nextLetter, text: "" }]);
    }

    function removeEditOption(idx: number) {
        if (editOptions.length <= 2) return;
        const removedKey = editOptions[idx].key;
        setEditOptions((prev) => prev.filter((_, i) => i !== idx));
        setEditCorrectKeys((prev) => prev.filter((k) => k !== removedKey));
    }

    async function handleSaveEdit(e: FormEvent) {
        e.preventDefault();
        if (!editingItem) return;
        setEditError(null);
        setSavingEdit(true);

        try {
            const res = await fetch(`/api/questions/${editingItem.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    topicName: editTopicName.trim(),
                    questionType: editType,
                    stem: editStem.trim(),
                    options: editOptions.map((o) => ({
                        key: o.key.trim().toUpperCase(),
                        text: o.text.trim(),
                    })),
                    correctKeys: editCorrectKeys,
                    explanation: editExplanation.trim() || null,
                }),
            });

            const data = (await res.json().catch(() => ({}))) as { error?: string };
            if (!res.ok) {
                throw new Error(data.error ?? "Failed to update question.");
            }

            setActionBanner(`Updated ${editingItem.externalId}.`);
            setEditingItem(null);
            setRefreshTick((t) => t + 1);
        } catch (err) {
            setEditError(
                err instanceof Error ? err.message : "Failed to save edits."
            );
        } finally {
            setSavingEdit(false);
        }
    }

    const actionableCount = previewSummary
        ? previewSummary.newCount + previewSummary.updatedCount
        : 0;

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900">
            <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
                <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
                    <div>
                        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                            Questions & Importer
                        </h1>
                        <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
                            Upload `.csv`, `.xlsx`, or `.json` files with dry-run validation
                            and duplicate skipping, and edit or remove individual MCQs.
                        </p>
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
                <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="flex items-center gap-2.5">
                            <FileSpreadsheet className="h-5 w-5 text-indigo-600" />
                            <div>
                                <h2 className="text-base font-semibold text-slate-900">
                                    Import Question File
                                </h2>
                                <p className="text-xs text-slate-500">
                                    Validates options, sorted correct keys, passage links, and
                                    content duplicates before committing.
                                </p>
                            </div>
                        </div>

                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800">
                            <Upload className="h-3.5 w-3.5" />
                            Choose .csv / .xlsx / .json
                            <input
                                type="file"
                                accept=".csv,.xlsx,.xls,.json"
                                className="hidden"
                                onChange={(e) =>
                                    handleFileSelected(e.target.files?.[0] ?? null)
                                }
                            />
                        </label>
                    </div>

                    {validatingFile && (
                        <div className="mt-4 flex items-center gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Validating {selectedFile?.name}...
                        </div>
                    )}

                    {importError && (
                        <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                            <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>{importError}</span>
                        </div>
                    )}

                    {previewSummary && (
                        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="space-y-1">
                                    <p className="text-sm font-semibold text-slate-900">
                                        {previewSummary.filename} —{" "}
                                        {previewSummary.errors.length > 0 ? (
                                            <span className="text-rose-700">
                                                {previewSummary.errors.length} Validation Error(s)
                                            </span>
                                        ) : actionableCount === 0 ? (
                                            <span className="text-amber-700">
                                                Already in Database (No Changes)
                                            </span>
                                        ) : (
                                            <span className="text-emerald-700">Ready to Import</span>
                                        )}
                                    </p>
                                    <p className="text-xs text-slate-600">
                                        Parsed: <strong>{previewSummary.totalParsed}</strong> • New:{" "}
                                        <strong>{previewSummary.newCount}</strong> • Updated:{" "}
                                        <strong>{previewSummary.updatedCount}</strong> • Already in
                                        DB: <strong>{previewSummary.unchangedCount}</strong>
                                        {previewSummary.skippedDuplicatesCount > 0 && (
                                            <>
                                                {" "}
                                                •{" "}
                                                <span className="font-semibold text-amber-700">
                                                    Skipped Duplicates:{" "}
                                                    {previewSummary.skippedDuplicatesCount}
                                                </span>
                                            </>
                                        )}
                                    </p>
                                </div>

                                {selectedFile && (
                                    <button
                                        type="button"
                                        disabled={
                                            committingFile ||
                                            previewSummary.errors.length > 0 ||
                                            actionableCount === 0
                                        }
                                        onClick={() => void runImport(selectedFile, false)}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                        {committingFile ? (
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                            <CheckCircle2 className="h-3.5 w-3.5" />
                                        )}
                                        {actionableCount > 0
                                            ? `Commit ${actionableCount} Question(s)`
                                            : "Nothing New to Import"}
                                    </button>
                                )}
                            </div>

                            {previewSummary.errors.length === 0 &&
                                actionableCount === 0 &&
                                previewSummary.unchangedCount > 0 && (
                                    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                                        All {previewSummary.unchangedCount} question(s) in this file
                                        already exist in your database with identical content.
                                    </div>
                                )}

                            {previewSummary.duplicateNotes.length > 0 && (
                                <ul className="mt-3 max-h-32 space-y-1 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                                    {previewSummary.duplicateNotes.slice(0, 50).map((note, i) => (
                                        <li key={i}>• {note}</li>
                                    ))}
                                    {previewSummary.duplicateNotes.length > 50 && (
                                        <li className="font-semibold">
                                            ... and {previewSummary.duplicateNotes.length - 50} more
                                            duplicates skipped.
                                        </li>
                                    )}
                                </ul>
                            )}

                            {previewSummary.errors.length > 0 && (
                                <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-rose-200 bg-white p-3 text-xs text-rose-700">
                                    {previewSummary.errors.slice(0, 50).map((err, i) => (
                                        <li key={i}>• {err}</li>
                                    ))}
                                    {previewSummary.errors.length > 50 && (
                                        <li className="font-semibold">
                                            ... and {previewSummary.errors.length - 50} more errors.
                                        </li>
                                    )}
                                </ul>
                            )}
                        </div>
                    )}
                </section>

                {actionBanner && (
                    <div className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs font-medium text-indigo-900">
                        <span>{actionBanner}</span>
                        <button
                            type="button"
                            onClick={() => setActionBanner(null)}
                            className="text-indigo-600 hover:text-indigo-900"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                )}

                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <form
                        onSubmit={handleSearchSubmit}
                        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
                    >
                        <div className="relative lg:col-span-2">
                            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                            <input
                                type="text"
                                placeholder="Search stem or external ID..."
                                value={searchInput}
                                onChange={(e) => setSearchInput(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                            />
                        </div>

                        <select
                            value={topicFilter}
                            onChange={(e) => {
                                setSelectedIds([]);
                                setPage(1);
                                setTopicFilter(e.target.value);
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                        >
                            <option value="all">All Topics</option>
                            {topics.map((t) => (
                                <option key={t.id} value={t.id}>
                                    {t.name}
                                </option>
                            ))}
                        </select>

                        <select
                            value={statusFilter}
                            onChange={(e) => {
                                setSelectedIds([]);
                                setPage(1);
                                setStatusFilter(e.target.value);
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                        >
                            <option value="all">All Statuses</option>
                            <option value="active">Active Only</option>
                            <option value="archived">Archived Only</option>
                        </select>

                        <div className="flex gap-2">
                            <select
                                value={typeFilter}
                                onChange={(e) => {
                                    setSelectedIds([]);
                                    setPage(1);
                                    setTypeFilter(e.target.value);
                                }}
                                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                            >
                                <option value="all">All Types</option>
                                <option value="single">Single</option>
                                <option value="multi">Multi</option>
                            </select>
                            <button
                                type="submit"
                                className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                            >
                                Search
                            </button>
                        </div>
                    </form>
                </section>

                {/* Bulk Action Toolbar */}
                {selectedIds.length > 0 && (
                    <section className="sticky top-[73px] z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-900 px-5 py-3 text-xs text-white shadow-md">
                        <div className="flex items-center gap-3">
                            <span className="font-semibold">
                                {selectedIds.length} question(s) selected
                            </span>
                            <button
                                type="button"
                                onClick={() => setSelectedIds([])}
                                className="text-slate-300 underline hover:text-white"
                            >
                                Clear
                            </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                disabled={runningBulk}
                                onClick={() => void handleBulkAction("archive")}
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-700 px-3 py-1.5 font-semibold text-white hover:bg-slate-600 disabled:opacity-50"
                            >
                                <Archive className="h-3.5 w-3.5" />
                                Archive Selected
                            </button>
                            <button
                                type="button"
                                disabled={runningBulk}
                                onClick={() => void handleBulkAction("restore")}
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-700 px-3 py-1.5 font-semibold text-white hover:bg-slate-600 disabled:opacity-50"
                            >
                                <ArchiveRestore className="h-3.5 w-3.5" />
                                Restore Selected
                            </button>
                            <button
                                type="button"
                                disabled={runningBulk}
                                onClick={() => void handleBulkAction("delete")}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                                {runningBulk ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                )}
                                Delete Selected
                            </button>
                        </div>
                    </section>
                )}

                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-3.5 text-xs text-slate-600">
                        <label className="inline-flex cursor-pointer items-center gap-2.5">
                            <input
                                type="checkbox"
                                checked={allOnPageSelected}
                                onChange={toggleSelectAllOnPage}
                                disabled={items.length === 0}
                                className="h-4 w-4 rounded border-slate-300 accent-slate-900"
                            />
                            <span>
                                Showing <strong>{items.length}</strong> of{" "}
                                <strong>{total.toLocaleString()}</strong> matching questions
                            </span>
                        </label>
                        <span>
                            Page {page} of {totalPages}
                        </span>
                    </div>

                    {loading ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                            Loading questions...
                        </div>
                    ) : listError ? (
                        <div className="p-6 text-xs text-rose-700">{listError}</div>
                    ) : items.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                            No questions found. Upload a file above to populate your bank.
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100">
                            {items.map((item) => {
                                const isSelected = selectedIds.includes(item.id);
                                return (
                                    <div
                                        key={item.id}
                                        className={`p-5 transition ${isSelected
                                            ? "bg-indigo-50/40"
                                            : item.isActive
                                                ? "bg-white"
                                                : "bg-slate-50/70 opacity-75"
                                            }`}
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-3">
                                            <div className="flex flex-wrap items-center gap-2.5 text-xs">
                                                <input
                                                    type="checkbox"
                                                    checked={isSelected}
                                                    onChange={() => toggleSelectOne(item.id)}
                                                    className="h-4 w-4 rounded border-slate-300 accent-slate-900"
                                                />
                                                <span className="font-mono font-bold text-slate-900">
                                                    {item.externalId}
                                                </span>
                                                <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                                                    {item.topicName}
                                                </span>
                                                <span className="rounded bg-sky-50 px-2 py-0.5 font-medium text-sky-700">
                                                    {item.questionType}
                                                </span>
                                                {!item.isActive && (
                                                    <span className="rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                                                        Archived
                                                    </span>
                                                )}
                                                {item.mistakeWeight > 0 && (
                                                    <span className="rounded bg-rose-50 px-2 py-0.5 font-medium text-rose-700">
                                                        Weight: {item.mistakeWeight}
                                                    </span>
                                                )}
                                            </div>

                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => openEditModal(item)}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                                >
                                                    <Pencil className="h-3.5 w-3.5" />
                                                    Edit
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => void handleToggleActive(item)}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                                >
                                                    {item.isActive ? (
                                                        <>
                                                            <Archive className="h-3.5 w-3.5" />
                                                            Archive
                                                        </>
                                                    ) : (
                                                        <>
                                                            <ArchiveRestore className="h-3.5 w-3.5" />
                                                            Restore
                                                        </>
                                                    )}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => void handleDelete(item)}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                    Delete
                                                </button>
                                            </div>
                                        </div>

                                        <p className="mt-2.5 whitespace-pre-line text-sm font-medium text-slate-900">
                                            {item.stem}
                                        </p>

                                        <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                            {item.options.map((opt) => {
                                                const isAnswer = item.correctKeys.includes(opt.key);
                                                return (
                                                    <div
                                                        key={opt.key}
                                                        className={`rounded-lg border px-3 py-1.5 text-xs ${isAnswer
                                                            ? "border-emerald-300 bg-emerald-50 font-semibold text-emerald-900"
                                                            : "border-slate-100 bg-slate-50 text-slate-700"
                                                            }`}
                                                    >
                                                        <span className="mr-1.5 font-bold">{opt.key}.</span>
                                                        {opt.text}
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {item.explanation && (
                                            <p className="mt-2 text-xs text-slate-500">
                                                Explanation: {item.explanation}
                                            </p>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {totalPages > 1 && (
                        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-3">
                            <button
                                type="button"
                                disabled={page <= 1}
                                onClick={() => {
                                    setSelectedIds([]);
                                    setPage((p) => Math.max(1, p - 1));
                                }}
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
                                onClick={() => {
                                    setSelectedIds([]);
                                    setPage((p) => Math.min(totalPages, p + 1));
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                                Next
                                <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    )}
                </section>
            </main>

            {editingItem && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
                    <form
                        onSubmit={handleSaveEdit}
                        className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <h2 className="text-base font-bold text-slate-900">
                                Edit {editingItem.externalId}
                            </h2>
                            <button
                                type="button"
                                onClick={() => setEditingItem(null)}
                                className="text-slate-400 hover:text-slate-700"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                                <label className="mb-1 block text-xs font-medium text-slate-700">
                                    Topic
                                </label>
                                <input
                                    type="text"
                                    list="existing-topics-list"
                                    value={editTopicName}
                                    onChange={(e) => setEditTopicName(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                                    required
                                />
                                <datalist id="existing-topics-list">
                                    {topics.map((t) => (
                                        <option key={t.id} value={t.name} />
                                    ))}
                                </datalist>
                            </div>

                            <div>
                                <label className="mb-1 block text-xs font-medium text-slate-700">
                                    Question Type
                                </label>
                                <select
                                    value={editType}
                                    onChange={(e) => {
                                        const nextType = e.target.value as "single" | "multi";
                                        setEditType(nextType);
                                        if (nextType === "single" && editCorrectKeys.length > 1) {
                                            setEditCorrectKeys([editCorrectKeys[0]]);
                                        }
                                    }}
                                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                                >
                                    <option value="single">Single Select</option>
                                    <option value="multi">Multi-Select</option>
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-medium text-slate-700">
                                Question Stem
                            </label>
                            <textarea
                                rows={3}
                                value={editStem}
                                onChange={(e) => setEditStem(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                                required
                            />
                        </div>

                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <label className="text-xs font-medium text-slate-700">
                                    Options (Check Correct Answer{editType === "multi" ? "s" : ""})
                                </label>
                                {editOptions.length < 6 && (
                                    <button
                                        type="button"
                                        onClick={addEditOption}
                                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                                    >
                                        <Plus className="h-3.5 w-3.5" />
                                        Add Option
                                    </button>
                                )}
                            </div>

                            {editOptions.map((opt, idx) => {
                                const isChecked = editCorrectKeys.includes(opt.key);
                                return (
                                    <div key={idx} className="flex items-center gap-2">
                                        <input
                                            type={editType === "single" ? "radio" : "checkbox"}
                                            name="edit-correct-key"
                                            checked={isChecked}
                                            onChange={() => toggleEditCorrectKey(opt.key)}
                                            className="h-4 w-4 accent-emerald-600"
                                        />
                                        <input
                                            type="text"
                                            value={opt.key}
                                            onChange={(e) => {
                                                const val = e.target.value.toUpperCase();
                                                setEditOptions((prev) =>
                                                    prev.map((o, i) => (i === idx ? { ...o, key: val } : o))
                                                );
                                            }}
                                            className="w-12 rounded-lg border border-slate-300 px-2 py-1.5 text-center text-xs font-bold"
                                            required
                                        />
                                        <input
                                            type="text"
                                            value={opt.text}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setEditOptions((prev) =>
                                                    prev.map((o, i) =>
                                                        i === idx ? { ...o, text: val } : o
                                                    )
                                                );
                                            }}
                                            className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                                            required
                                        />
                                        {editOptions.length > 2 && (
                                            <button
                                                type="button"
                                                onClick={() => removeEditOption(idx)}
                                                className="text-slate-400 hover:text-rose-600"
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-medium text-slate-700">
                                Explanation (Optional)
                            </label>
                            <textarea
                                rows={2}
                                value={editExplanation}
                                onChange={(e) => setEditExplanation(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                            />
                        </div>

                        {editError && (
                            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                                {editError}
                            </div>
                        )}

                        <div className="flex justify-end gap-3 border-t border-slate-100 pt-3">
                            <button
                                type="button"
                                onClick={() => setEditingItem(null)}
                                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={savingEdit}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                            >
                                {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                Save Changes
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}