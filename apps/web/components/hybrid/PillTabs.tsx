"use client";

import { useRef } from "react";

export interface PillTabItem<T extends string> {
  key: T;
  label: string;
}

export default function PillTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  fullWidth = false,
}: {
  items: ReadonlyArray<PillTabItem<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  fullWidth?: boolean;
}) {
  const btnRefs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});

  function handleKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % items.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + items.length) % items.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = items.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const target = items[nextIdx].key;
      onChange(target);
      btnRefs.current[target]?.focus();
    }
  }

  return (
    <div
      className={`wm-l2-track${fullWidth ? " is-full" : ""}`}
      role="tablist"
      aria-label={ariaLabel}
    >
      {items.map((item, idx) => {
        const active = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              btnRefs.current[item.key] = el;
            }}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            className="wm-l2-pill"
            onClick={() => onChange(item.key)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
