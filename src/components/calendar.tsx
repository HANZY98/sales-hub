"use client";

import { useMemo, useState } from "react";
import { HUB_CONFIG } from "@/config/hub";
import {
  addDays,
  bookableLeads,
  buildCallSlots,
  dateAtMinutes,
  gridHours,
  isAvailableAt,
  minutesToTimeString,
  mondayOf,
  parseAvailabilityRecords,
  preferredContactField,
  slotStarts,
  slotsForPerson,
  slotsInWeek,
  WEEKDAYS,
  windowsForOwner,
  type AvailabilityWindow,
  type CallSlot,
} from "@/lib/calendar";
import { fmtDate, fmtTime } from "@/lib/format";
import type { Access, HubModel, Lead, Person } from "@/lib/logic";
import type { HubData } from "@/lib/types";
import {
  clearLeadCallBooking,
  deleteAvailabilityWindow,
  describeError,
  insertAvailabilityWindow,
  updateAvailabilityWindow,
  updateLeadCallBooking,
} from "@/lib/zoho";
import { EmptyNote, Panel, inputClass } from "./ui";

const PERSON_TONES = ["bg-brand/90", "bg-navy/80", "bg-good/90", "bg-[#5b6abf]", "bg-[#8a5a2b]"];

function toneFor(personId: string, people: Person[]): string {
  const index = Math.max(0, people.findIndex((person) => person.id === personId));
  return PERSON_TONES[index % PERSON_TONES.length];
}

function WeekNav({ weekStart, onChange }: { weekStart: Date; onChange: (next: Date) => void }) {
  const end = addDays(weekStart, 6);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="rounded-lg border border-line px-2.5 py-1.5 text-sm font-medium text-navy hover:bg-panel"
        onClick={() => onChange(addDays(weekStart, -7))}
      >
        Previous
      </button>
      <button
        type="button"
        className="rounded-lg border border-line px-2.5 py-1.5 text-sm font-medium text-navy hover:bg-panel"
        onClick={() => onChange(mondayOf(new Date()))}
      >
        This week
      </button>
      <button
        type="button"
        className="rounded-lg border border-line px-2.5 py-1.5 text-sm font-medium text-navy hover:bg-panel"
        onClick={() => onChange(addDays(weekStart, 7))}
      >
        Next
      </button>
      <p className="ml-2 text-sm font-medium text-navy">
        {fmtDate(weekStart)} – {fmtDate(end)}
      </p>
    </div>
  );
}

function AvailabilityEditor({
  people,
  windows,
  canEditAll,
  defaultOwnerId,
  preview,
  onChange,
}: {
  people: Person[];
  windows: AvailabilityWindow[];
  canEditAll: boolean;
  defaultOwnerId: string;
  preview: boolean;
  onChange: (next: AvailabilityWindow[]) => void;
}) {
  const [ownerId, setOwnerId] = useState(defaultOwnerId || people[0]?.id || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const owner = people.find((person) => person.id === ownerId) ?? people[0];
  const mine = owner ? windowsForOwner(windows, owner.id) : [];

  const saveWindow = async (window: AvailabilityWindow, patch: Partial<AvailabilityWindow>) => {
    if (!owner) return;
    setBusy(true);
    setError(null);
    const next = { ...window, ...patch };
    const raw = {
      ...window.raw,
      Weekday: WEEKDAYS[next.weekday],
      Start_Time: minutesToTimeString(next.startMinutes),
      End_Time: minutesToTimeString(next.endMinutes),
      Owner: { id: owner.id, name: owner.name },
    };
    try {
      if (!preview) {
        await updateAvailabilityWindow(HUB_CONFIG, window.id, {
          ownerId: owner.id,
          ownerName: owner.name,
          weekday: next.weekday,
          startMinutes: next.startMinutes,
          endMinutes: next.endMinutes,
        });
      }
      onChange(windows.map((row) => (row.id === window.id ? { ...next, raw } : row)));
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  };

  const addWindow = async (weekday: number) => {
    if (!owner) return;
    setBusy(true);
    setError(null);
    try {
      const payload = {
        ownerId: owner.id,
        ownerName: owner.name,
        weekday,
        startMinutes: 9 * 60,
        endMinutes: 17 * 60,
      };
      const id = preview
        ? `preview-${Date.now()}`
        : await insertAvailabilityWindow(HUB_CONFIG, payload);
      const record = {
        id,
        Owner: { id: owner.id, name: owner.name },
        Weekday: WEEKDAYS[weekday],
        Start_Time: minutesToTimeString(payload.startMinutes),
        End_Time: minutesToTimeString(payload.endMinutes),
      };
      onChange([
        ...windows,
        {
          id,
          ownerId: owner.id,
          ownerName: owner.name,
          weekday,
          startMinutes: payload.startMinutes,
          endMinutes: payload.endMinutes,
          raw: record,
        },
      ]);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  };

  const removeWindow = async (window: AvailabilityWindow) => {
    setBusy(true);
    setError(null);
    try {
      if (!preview && !window.id.startsWith("preview-")) {
        await deleteAvailabilityWindow(HUB_CONFIG, window.id);
      }
      onChange(windows.filter((row) => row.id !== window.id));
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  };

  if (!owner) return <EmptyNote>Nobody on the sales team to set availability for.</EmptyNote>;

  return (
    <div className="space-y-4">
      {canEditAll ? (
        <label className="flex items-center gap-2 text-sm font-medium text-charcoal">
          Availability for
          <select value={owner.id} onChange={(event) => setOwnerId(event.target.value)} className={inputClass} disabled={busy}>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="text-sm text-mute">Your weekly call windows. Bookings outside these times are blocked.</p>
      )}
      {error ? <p className="text-sm text-bad">{error}</p> : null}
      <ul className="space-y-3">
        {WEEKDAYS.map((label, weekday) => {
          const rows = mine.filter((window) => window.weekday === weekday);
          return (
            <li key={label} className="grid gap-2 border-b border-line pb-3 last:border-0 sm:grid-cols-[6rem_1fr]">
              <p className="pt-1.5 text-sm font-semibold text-navy">{label}</p>
              <div className="space-y-2">
                {rows.length === 0 ? <p className="text-sm text-mute">Unavailable</p> : null}
                {rows.map((window) => (
                  <div key={window.id} className="flex flex-wrap items-center gap-2">
                    <input
                      type="time"
                      className={inputClass}
                      value={minutesToTimeString(window.startMinutes)}
                      disabled={busy}
                      onChange={(event) => {
                        const [h, m] = event.target.value.split(":").map(Number);
                        void saveWindow(window, { startMinutes: h * 60 + m });
                      }}
                    />
                    <span className="text-mute">to</span>
                    <input
                      type="time"
                      className={inputClass}
                      value={minutesToTimeString(window.endMinutes)}
                      disabled={busy}
                      onChange={(event) => {
                        const [h, m] = event.target.value.split(":").map(Number);
                        void saveWindow(window, { endMinutes: h * 60 + m });
                      }}
                    />
                    <button
                      type="button"
                      className="text-sm font-medium text-bad hover:underline"
                      disabled={busy}
                      onClick={() => void removeWindow(window)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="text-sm font-semibold text-brand-strong hover:underline"
                  disabled={busy}
                  onClick={() => void addWindow(weekday)}
                >
                  Add window
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {preview ? <p className="text-xs text-mute">Preview only — changes stay on this page until you refresh.</p> : null}
    </div>
  );
}

export function CalendarView({
  data,
  model,
  people,
  access,
  scopeId,
  onDataChange,
}: {
  data: HubData;
  model: HubModel;
  people: Person[];
  access: Access;
  /** null = whole team (company overview). */
  scopeId: string | null;
  onDataChange: (next: Pick<HubData, "records" | "availability">) => void;
}) {
  const company = access.level === "company";
  const [weekStart, setWeekStart] = useState(() => mondayOf(data.loadedAt));
  const [selected, setSelected] = useState<CallSlot | null>(null);
  const [booking, setBooking] = useState<{ day: Date; minutes: number; personId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<"week" | "availability">("week");

  const windows = useMemo(() => parseAvailabilityRecords(data.availability, HUB_CONFIG), [data.availability]);
  const preferred = preferredContactField(data.fields, HUB_CONFIG);
  const preferredApi = preferred?.api_name ?? null;
  const callTakerApi = model.diagnostics.callTakerField?.api_name ?? null;

  const allSlots = useMemo(
    () => buildCallSlots(model.leads, data.fields, HUB_CONFIG, windows),
    [model.leads, data.fields, windows],
  );
  const visibleSlots = useMemo(() => {
    const scoped = slotsForPerson(allSlots, scopeId);
    return slotsInWeek(scoped, weekStart);
  }, [allSlots, scopeId, weekStart]);

  const hours = useMemo(() => gridHours(scopeId ? windowsForOwner(windows, scopeId) : windows), [windows, scopeId]);
  const starts = useMemo(
    () => slotStarts(hours.startMinutes, hours.endMinutes, HUB_CONFIG.calendar.slotMinutes),
    [hours],
  );
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)), [weekStart]);

  const personFilterId = scopeId;
  const availabilityOwnerId = scopeId || people[0]?.id || "";

  const bookables = useMemo(() => {
    if (!booking) return [];
    return bookableLeads(model.leads, data.fields, HUB_CONFIG, booking.personId);
  }, [booking, model.leads, data.fields]);

  const patchRecords = (leadId: string, values: Record<string, unknown>) => {
    const records = data.records.map((record) => (record.id === leadId ? { ...record, ...values } : record));
    onDataChange({ records, availability: data.availability });
  };

  const bookLead = async (lead: Lead) => {
    if (!booking || !preferredApi) return;
    const start = dateAtMinutes(booking.day, booking.minutes);
    const person = people.find((entry) => entry.id === booking.personId);
    if (!person) return;
    if (!isAvailableAt(windows, person.id, start, HUB_CONFIG.calendar.slotMinutes)) {
      setError("That time is outside their availability.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateLeadCallBooking(HUB_CONFIG, lead.id, preferredApi, start, person, callTakerApi);
      patchRecords(lead.id, {
        [preferredApi]: start.toISOString(),
        ...(callTakerApi ? { [callTakerApi]: { id: person.id, name: person.name } } : {}),
      });
      setBooking(null);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  };

  const clearBooking = async (slot: CallSlot) => {
    if (!preferredApi) return;
    setBusy(true);
    setError(null);
    try {
      await clearLeadCallBooking(HUB_CONFIG, slot.leadId, preferredApi);
      patchRecords(slot.leadId, { [preferredApi]: null });
      setSelected(null);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  };

  const moveBooking = async (slot: CallSlot, minutes: number, day: Date) => {
    if (!preferredApi) return;
    const start = dateAtMinutes(day, minutes);
    if (!isAvailableAt(windows, slot.personId, start, HUB_CONFIG.calendar.slotMinutes)) {
      setError("That time is outside their availability.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateLeadCallBooking(HUB_CONFIG, slot.leadId, preferredApi, start, null, null);
      patchRecords(slot.leadId, { [preferredApi]: start.toISOString() });
      setSelected(null);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  };

  const cellSlots = (day: Date, minutes: number) => {
    const start = dateAtMinutes(day, minutes);
    const end = new Date(start.getTime() + HUB_CONFIG.calendar.slotMinutes * 60_000);
    return visibleSlots.filter((slot) => slot.start < end && slot.end > start && slot.start.getDate() === day.getDate());
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg border border-line bg-white p-1">
          <button
            type="button"
            className={`rounded-md px-3 py-1.5 text-sm font-semibold ${panel === "week" ? "bg-brand-soft text-brand-strong" : "text-mute"}`}
            onClick={() => setPanel("week")}
          >
            Week
          </button>
          <button
            type="button"
            className={`rounded-md px-3 py-1.5 text-sm font-semibold ${
              panel === "availability" ? "bg-brand-soft text-brand-strong" : "text-mute"
            }`}
            onClick={() => setPanel("availability")}
          >
            Availability
          </button>
        </div>
        {panel === "week" ? <WeekNav weekStart={weekStart} onChange={setWeekStart} /> : null}
      </div>

      {error ? (
        <p className="rounded-lg border border-bad/30 bg-bad-soft px-4 py-3 text-sm text-bad" role="alert">
          {error}
        </p>
      ) : null}

      {!preferredApi ? (
        <EmptyNote>
          The Preferred Contact Date &amp; Time field was not found, so the calendar has nothing to show. Check the Setup
          check tab.
        </EmptyNote>
      ) : null}

      {panel === "availability" ? (
        <Panel title="Call availability" hint="Bookings are only offered inside these windows">
          <div className="px-5 py-4">
            <AvailabilityEditor
              people={people}
              windows={windows}
              canEditAll={company}
              defaultOwnerId={availabilityOwnerId}
              preview={data.preview}
              onChange={(next) =>
                onDataChange({
                  records: data.records,
                  availability: next.map((window) => window.raw),
                })
              }
            />
          </div>
        </Panel>
      ) : (
        <Panel
          title={scopeId ? "Call calendar" : "Team call calendar"}
          hint={`${HUB_CONFIG.calendar.slotMinutes}-minute slots from Preferred Contact Date & Time`}
        >
          {company && !scopeId ? (
            <div className="flex flex-wrap gap-3 border-b border-line px-5 py-3 text-xs">
              {people.map((person) => (
                <span key={person.id} className="inline-flex items-center gap-1.5 font-medium text-navy">
                  <span className={`h-2.5 w-2.5 rounded-sm ${toneFor(person.id, people)}`} />
                  {person.name}
                </span>
              ))}
            </div>
          ) : null}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] border-collapse text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-mute">
                  <th className="w-16 px-3 py-2.5 font-medium">Time</th>
                  {days.map((day) => (
                    <th key={day.toISOString()} className="px-2 py-2.5 font-medium">
                      {day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {starts.map((minutes) => (
                  <tr key={minutes} className="border-b border-line/70">
                    <td className="px-3 py-1 align-top text-xs text-mute tabular-nums">{minutesToTimeString(minutes)}</td>
                    {days.map((day) => {
                      const inSlots = cellSlots(day, minutes);
                      const slotStart = dateAtMinutes(day, minutes);
                      const personIdForCell =
                        personFilterId ||
                        people.find((person) =>
                          isAvailableAt(windows, person.id, slotStart, HUB_CONFIG.calendar.slotMinutes),
                        )?.id ||
                        "";
                      const available =
                        personFilterId != null
                          ? isAvailableAt(windows, personFilterId, slotStart, HUB_CONFIG.calendar.slotMinutes)
                          : personIdForCell !== "";
                      return (
                        <td key={`${day.toISOString()}-${minutes}`} className="relative h-12 border-l border-line/60 p-0.5 align-top">
                          {inSlots.length === 0 ? (
                            <button
                              type="button"
                              disabled={!available || !preferredApi || busy || !personIdForCell}
                              title={available ? "Book a call" : "Outside availability"}
                              className={`h-full min-h-11 w-full rounded ${
                                available ? "hover:bg-brand-soft/60" : "bg-panel/40"
                              } disabled:cursor-default disabled:hover:bg-transparent`}
                              onClick={() => {
                                if (!available || !personIdForCell) return;
                                setSelected(null);
                                setBooking({ day, minutes, personId: personIdForCell });
                              }}
                            />
                          ) : (
                            inSlots.map((slot) => (
                              <button
                                key={slot.leadId}
                                type="button"
                                onClick={() => {
                                  setBooking(null);
                                  setSelected(slot);
                                }}
                                className={`mb-0.5 block w-full truncate rounded px-1.5 py-1 text-left text-[11px] font-semibold text-white ${toneFor(
                                  slot.personId,
                                  people,
                                )} ${slot.clash || slot.outsideAvailability ? "ring-2 ring-bad" : ""}`}
                                title={`${slot.name} · ${fmtTime(slot.start)}${slot.outsideAvailability ? " (outside availability)" : ""}${
                                  slot.clash ? " (clash)" : ""
                                }`}
                              >
                                {slot.name}
                              </button>
                            ))
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visibleSlots.length === 0 ? (
            <div className="border-t border-line px-5 py-4">
              <EmptyNote>No preferred call times in this week for the current view.</EmptyNote>
            </div>
          ) : null}
        </Panel>
      )}

      {selected ? (
        <Panel title={selected.name} hint={`Call with ${selected.personName}`}>
          <div className="space-y-3 px-5 py-4 text-sm">
            <p>
              <span className="text-mute">When: </span>
              {fmtDate(selected.start)}, {fmtTime(selected.start)} – {fmtTime(selected.end)}
            </p>
            {selected.email ? (
              <p>
                <span className="text-mute">Email: </span>
                {selected.email}
              </p>
            ) : null}
            {selected.outsideAvailability ? (
              <p className="text-bad">This slot is outside {selected.personName}&apos;s availability.</p>
            ) : null}
            {selected.clash ? <p className="text-bad">This overlaps another call for the same person.</p> : null}
            <div className="flex flex-wrap gap-2 pt-1">
              <label className="flex items-center gap-2 text-sm">
                Move to
                <input
                  type="datetime-local"
                  className={inputClass}
                  defaultValue={`${selected.start.getFullYear()}-${String(selected.start.getMonth() + 1).padStart(2, "0")}-${String(selected.start.getDate()).padStart(2, "0")}T${minutesToTimeString(selected.start.getHours() * 60 + selected.start.getMinutes())}`}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (!value) return;
                    const next = new Date(value);
                    void moveBooking(selected, next.getHours() * 60 + next.getMinutes(), next);
                  }}
                />
              </label>
              <button
                type="button"
                className="rounded-lg border border-line px-3 py-1.5 font-medium text-navy hover:bg-panel"
                disabled={busy}
                onClick={() => void clearBooking(selected)}
              >
                Clear booking
              </button>
              <button type="button" className="rounded-lg px-3 py-1.5 font-medium text-mute hover:text-navy" onClick={() => setSelected(null)}>
                Close
              </button>
            </div>
          </div>
        </Panel>
      ) : null}

      {booking ? (
        <Panel title="Book a call" hint={`${fmtDate(booking.day)} at ${minutesToTimeString(booking.minutes)}`}>
          <div className="px-5 py-4">
            {bookables.length === 0 ? (
              <EmptyNote>No open leads without a preferred time for this person.</EmptyNote>
            ) : (
              <ul className="divide-y divide-line">
                {bookables.slice(0, 40).map((lead) => (
                  <li key={lead.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div>
                      <p className="font-medium text-navy">{lead.name || lead.email || "Unnamed lead"}</p>
                      <p className="text-xs text-mute">{lead.source || "No source"}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      className="rounded-lg bg-brand-strong px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#bf3a17] disabled:opacity-50"
                      onClick={() => void bookLead(lead)}
                    >
                      Book
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="mt-3 text-sm font-medium text-mute hover:text-navy" onClick={() => setBooking(null)}>
              Cancel
            </button>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
