"use client";

import { useEffect, useRef, useState } from "react";
import {
  fmtDate,
  periodLabel,
  RANGE_OPTIONS,
  startOfDay,
  type CustomRange,
  type RangeKey,
} from "@/lib/format";
import { inputClass } from "./ui";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function sameDay(a: Date | null, b: Date | null): boolean {
  return !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function monthDays(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const total = new Date(year, month + 1, 0).getDate();
  const cells: Date[] = [];
  for (let i = 0; i < lead; i++) cells.push(new Date(year, month, 1 - lead + i));
  for (let day = 1; day <= total; day++) cells.push(new Date(year, month, day));
  while (cells.length % 7 !== 0) {
    const last = cells[cells.length - 1];
    cells.push(new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1));
  }
  return cells;
}

function inRange(day: Date, from: Date | null, to: Date | null): boolean {
  if (!from || !to) return false;
  const first = from <= to ? from : to;
  const last = from <= to ? to : from;
  const time = startOfDay(day).getTime();
  return time >= first.getTime() && time <= last.getTime();
}

function Calendar({
  draft,
  onPick,
}: {
  draft: { from: Date | null; to: Date | null };
  onPick: (day: Date) => void;
}) {
  const focus = draft.to ?? draft.from ?? new Date();
  const [cursor, setCursor] = useState(() => new Date(focus.getFullYear(), focus.getMonth(), 1));

  useEffect(() => {
    const next = draft.to ?? draft.from;
    if (next) setCursor(new Date(next.getFullYear(), next.getMonth(), 1));
  }, [draft.from, draft.to]);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const cells = monthDays(year, month);
  const title = cursor.toLocaleDateString("en-GB", { month: "long", year: "numeric" });

  return (
    <div className="w-[280px]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => setCursor(new Date(year, month - 1, 1))}
          className="rounded-md px-2 py-1 text-sm font-semibold text-navy hover:bg-panel"
        >
          ‹
        </button>
        <p className="font-display text-sm font-bold text-navy">{title}</p>
        <button
          type="button"
          aria-label="Next month"
          onClick={() => setCursor(new Date(year, month + 1, 1))}
          className="rounded-md px-2 py-1 text-sm font-semibold text-navy hover:bg-panel"
        >
          ›
        </button>
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center text-[11px] font-medium text-mute">
        {WEEKDAYS.map((day) => (
          <span key={day} className="py-1">
            {day}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center text-sm">
        {cells.map((day) => {
          const current = day.getMonth() === month;
          const selected = sameDay(day, draft.from) || sameDay(day, draft.to);
          const between = inRange(day, draft.from, draft.to);
          return (
            <button
              key={day.toISOString()}
              type="button"
              onClick={() => onPick(startOfDay(day))}
              className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full tabular-nums ${
                selected
                  ? "bg-brand-strong font-semibold text-white"
                  : between
                    ? "bg-brand-soft font-medium text-brand-strong"
                    : current
                      ? "text-charcoal hover:bg-panel"
                      : "text-mute/50 hover:bg-panel"
              }`}
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Period control: Day / Week / Month / Year / All time, plus Date range,
 * which opens a calendar to click a from date and a to date.
 */
export function PeriodPicker({
  period,
  custom,
  onPeriod,
  onCustom,
}: {
  period: RangeKey;
  custom: CustomRange | null;
  onPeriod: (period: RangeKey) => void;
  onCustom: (range: CustomRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(period === "custom");
  const [draft, setDraft] = useState<{ from: Date | null; to: Date | null }>(() =>
    custom ? { from: startOfDay(custom.from), to: startOfDay(custom.to) } : { from: null, to: null },
  );
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const choosePreset = (key: Exclude<RangeKey, "custom">) => {
    onPeriod(key);
    setPicking(false);
    setOpen(false);
  };

  const openRange = () => {
    setPicking(true);
    setDraft(custom ? { from: startOfDay(custom.from), to: startOfDay(custom.to) } : { from: null, to: null });
  };

  const pickDay = (day: Date) => {
    if (!draft.from || draft.to) {
      setDraft({ from: day, to: null });
      return;
    }
    const from = draft.from <= day ? draft.from : day;
    const to = draft.from <= day ? day : draft.from;
    setDraft({ from, to });
    onCustom({ from, to });
    onPeriod("custom");
    setOpen(false);
  };

  return (
    <div className="relative" ref={root}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby="period-label"
        onClick={() => {
          setOpen((value) => !value);
          setPicking(period === "custom");
          if (custom) setDraft({ from: startOfDay(custom.from), to: startOfDay(custom.to) });
        }}
        className={`${inputClass} inline-flex min-w-[9.5rem] items-center justify-between gap-2`}
      >
        <span>{periodLabel(period, custom)}</span>
        <span aria-hidden="true" className="text-mute">
          ▾
        </span>
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Choose period"
          className="absolute top-full left-0 z-30 mt-2 overflow-hidden rounded-xl border border-line bg-white shadow-lg"
        >
          {!picking ? (
            <ul className="min-w-[11rem] py-1 text-sm">
              {RANGE_OPTIONS.map((option) => (
                <li key={option.key}>
                  <button
                    type="button"
                    onClick={() => choosePreset(option.key)}
                    className={`flex w-full items-center px-3 py-2 text-left hover:bg-panel ${
                      period === option.key ? "font-semibold text-brand-strong" : "text-charcoal"
                    }`}
                  >
                    {option.label}
                  </button>
                </li>
              ))}
              <li className="border-t border-line">
                <button
                  type="button"
                  onClick={openRange}
                  className={`flex w-full items-center px-3 py-2 text-left hover:bg-panel ${
                    period === "custom" ? "font-semibold text-brand-strong" : "text-charcoal"
                  }`}
                >
                  Date range
                </button>
              </li>
            </ul>
          ) : (
            <div className="p-3">
              <div className="mb-3 flex items-center justify-between gap-3">
                <button type="button" onClick={() => setPicking(false)} className="text-xs font-semibold text-mute hover:text-navy">
                  ← Presets
                </button>
                <p className="text-xs text-mute">
                  {!draft.from ? "Click the start date" : !draft.to ? "Click the end date" : `${fmtDate(draft.from)} to ${fmtDate(draft.to)}`}
                </p>
              </div>
              <Calendar draft={draft} onPick={pickDay} />
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
