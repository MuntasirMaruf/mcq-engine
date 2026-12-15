"use client";

import { useEffect, useRef } from "react";
import type { SessionItemDTO } from "./QuestionRenderer";

type QuestionPaletteProps = {
    items: SessionItemDTO[];
    currentIndex: number;
    isLocked?: boolean;
    onSelectIndex: (index: number) => void;
    onSelectOptionByIndex?: (optionIndex: number) => void;
    onClearSelection?: () => void;
    onToggleFlag?: () => void;
};

export function QuestionPalette({
    items,
    currentIndex,
    isLocked = false,
    onSelectIndex,
    onSelectOptionByIndex,
    onClearSelection,
    onToggleFlag,
}: QuestionPaletteProps) {
    const currentItem = items[currentIndex];
    const answeredCount = items.filter((i) => i.selectedKeys.length > 0).length;
    const flaggedCount = items.filter((i) => i.isFlagged).length;

    const handlersRef = useRef({
        currentIndex,
        totalItems: items.length,
        optionCount: currentItem?.options.length ?? 0,
        isLocked,
        onSelectIndex,
        onSelectOptionByIndex,
        onClearSelection,
        onToggleFlag,
    });

    useEffect(() => {
        handlersRef.current = {
            currentIndex,
            totalItems: items.length,
            optionCount: currentItem?.options.length ?? 0,
            isLocked,
            onSelectIndex,
            onSelectOptionByIndex,
            onClearSelection,
            onToggleFlag,
        };
    }, [
        currentIndex,
        items.length,
        currentItem?.options.length,
        isLocked,
        onSelectIndex,
        onSelectOptionByIndex,
        onClearSelection,
        onToggleFlag,
    ]);

    useEffect(() => {
        function handleKeyDown(e: KeyboardEvent) {
            if (e.metaKey || e.ctrlKey || e.altKey) return;

            const target = e.target as HTMLElement | null;
            if (
                target &&
                (target.tagName === "INPUT" ||
                    target.tagName === "TEXTAREA" ||
                    target.tagName === "SELECT" ||
                    target.isContentEditable)
            ) {
                return;
            }

            const h = handlersRef.current;

            if (e.key === "ArrowLeft") {
                e.preventDefault();
                if (h.currentIndex > 0) h.onSelectIndex(h.currentIndex - 1);
                return;
            }

            if (e.key === "ArrowRight") {
                e.preventDefault();
                if (h.currentIndex < h.totalItems - 1) {
                    h.onSelectIndex(h.currentIndex + 1);
                }
                return;
            }

            const lower = e.key.toLowerCase();
            if (lower === "f") {
                e.preventDefault();
                h.onToggleFlag?.();
                return;
            }

            if (lower === "c" && !h.isLocked) {
                e.preventDefault();
                h.onClearSelection?.();
                return;
            }

            if (/^[1-5]$/.test(e.key) && !h.isLocked) {
                const optionIdx = Number(e.key) - 1;
                if (optionIdx < h.optionCount) {
                    e.preventDefault();
                    h.onSelectOptionByIndex?.(optionIdx);
                }
            }
        }

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    return (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between text-xs font-semibold text-slate-700">
                <span>Question Palette</span>
                <span className="text-slate-500">
                    {answeredCount}/{items.length} Answered
                </span>
            </div>

            <div className="grid grid-cols-5 gap-2 sm:grid-cols-6 lg:grid-cols-5">
                {items.map((item, idx) => {
                    const isCurrent = idx === currentIndex;
                    const isAnswered = item.selectedKeys.length > 0;

                    let tileStyle = "bg-slate-100 text-slate-700 hover:bg-slate-200";
                    if (item.isRevealed && item.outcome === "correct") {
                        tileStyle = "bg-emerald-600 text-white hover:bg-emerald-700";
                    } else if (item.isRevealed && item.outcome === "wrong") {
                        tileStyle = "bg-rose-600 text-white hover:bg-rose-700";
                    } else if (isAnswered) {
                        tileStyle = "bg-indigo-600 text-white hover:bg-indigo-700";
                    }

                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => onSelectIndex(idx)}
                            title={`Q${item.position}${item.renderGroupId ? " (Passage)" : ""}`}
                            className={`relative flex h-9 items-center justify-center rounded-lg text-xs font-semibold transition ${tileStyle} ${isCurrent ? "ring-2 ring-slate-900 ring-offset-1" : ""
                                }`}
                        >
                            {item.position}
                            {item.isFlagged && (
                                <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full border border-white bg-amber-400" />
                            )}
                            {item.renderGroupId && (
                                <span className="absolute bottom-0.5 h-0.5 w-3 rounded-full bg-current opacity-50" />
                            )}
                        </button>
                    );
                })}
            </div>

            <div className="mt-4 flex flex-wrap gap-3 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded bg-indigo-600" /> Answered (
                    {answeredCount})
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Flagged (
                    {flaggedCount})
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded bg-slate-200" /> Unanswered (
                    {items.length - answeredCount})
                </span>
            </div>

            <div className="mt-3 rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] text-slate-500">
                Shortcuts: <strong className="text-slate-700">1–5</strong> pick •{" "}
                <strong className="text-slate-700">C</strong> clear •{" "}
                <strong className="text-slate-700">F</strong> flag •{" "}
                <strong className="text-slate-700">←/→</strong> move
            </div>
        </div>
    );
}