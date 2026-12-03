import { useId, type ReactNode } from "react";

/**
 * A small "i" symbol that shows an explanation when hovered over (or reached
 * with the keyboard). The pop-up is placed against the nearest positioned
 * parent, so the box it sits in needs `relative`.
 */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <span className="group flex">
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        className="flex h-4 w-4 cursor-help items-center justify-center rounded-full text-mute hover:text-navy"
      >
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="10" cy="10" r="8" />
          <path d="M10 9v5" strokeLinecap="round" />
          <circle cx="10" cy="6.2" r="0.6" fill="currentColor" />
        </svg>
      </button>
      <span
        id={id}
        role="tooltip"
        className="absolute inset-x-3 top-11 z-20 hidden space-y-2 rounded-lg border border-line bg-white p-3 text-left text-xs leading-relaxed font-normal text-body shadow-lg group-focus-within:block group-hover:block"
      >
        {children}
      </span>
    </span>
  );
}
