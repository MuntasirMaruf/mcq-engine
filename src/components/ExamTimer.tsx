"use client";

import { useEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";

type ExamTimerProps = {
    expiresAt: number;
    serverNow: number;
    onExpire: () => void;
};

function formatDuration(ms: number): string {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const pad = (n: number) => String(n).padStart(2, "0");
    if (hours > 0) {
        return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    }
    return `${pad(minutes)}:${pad(seconds)}`;
}

export function ExamTimer({ expiresAt, serverNow, onExpire }: ExamTimerProps) {
    const [remainingMs, setRemainingMs] = useState<number>(() =>
        Math.max(0, expiresAt - serverNow)
    );
    const offsetRef = useRef<number>(0);
    const hasExpiredRef = useRef<boolean>(false);
    const onExpireRef = useRef(onExpire);

    useEffect(() => {
        onExpireRef.current = onExpire;
    }, [onExpire]);

    useEffect(() => {
        offsetRef.current = serverNow - Date.now();

        const tick = () => {
            const nextRemaining = Math.max(
                0,
                expiresAt - (Date.now() + offsetRef.current)
            );
            setRemainingMs(nextRemaining);

            if (nextRemaining <= 0 && !hasExpiredRef.current) {
                hasExpiredRef.current = true;
                onExpireRef.current();
            }
        };

        const immediate = setTimeout(tick, 0);
        const interval = setInterval(tick, 250);
        return () => {
            clearTimeout(immediate);
            clearInterval(interval);
        };
    }, [expiresAt, serverNow]);

    const isCritical = remainingMs > 0 && remainingMs < 60_000;
    const isWarning = remainingMs >= 60_000 && remainingMs < 300_000;

    return (
        <div
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-sm font-bold tabular-nums ${isCritical
                ? "animate-pulse border-rose-300 bg-rose-50 text-rose-700"
                : isWarning
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-slate-200 bg-slate-50 text-slate-800"
                }`}
        >
            <Clock className="h-4 w-4" />
            <span>{formatDuration(remainingMs)}</span>
        </div>
    );
}