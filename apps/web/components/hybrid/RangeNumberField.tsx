"use client";

import { useEffect, useRef, useState } from "react";
import { parseNumberDraft, resolveNumberDraftOnBlur } from "@/lib/number-input";

export default function RangeNumberField({
  id,
  label,
  unit,
  value,
  min,
  max,
  step,
  error,
  onChange,
}: {
  id: string;
  label: string;
  unit?: string;
  value: number;
  min: number;
  // Tanpa max, kolom angka tidak punya batas atas dan slider tidak ditampilkan.
  max?: number;
  step: number;
  error?: string;
  onChange: (nextValue: number) => void;
}) {
  const safeValue = Number.isFinite(value) ? value : 0;
  const sliderVal = max === undefined ? safeValue : Math.min(Math.max(safeValue, min), max);
  const [text, setText] = useState(() => String(safeValue));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setText(String(safeValue));
  }, [safeValue]);

  return (
    <div className="fld">
      <div className="label-row">
        <label htmlFor={id}>{label}</label>
        {unit && <span className="unit">{unit}</span>}
      </div>
      <input
        id={id}
        type="number"
        className="tabular-nums"
        value={text}
        min={min}
        step="any"
        aria-invalid={error ? "true" : undefined}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onChange={(e) => {
          setText(e.target.value);
          const parsed = parseNumberDraft(e.target.value);
          if (parsed !== null) onChange(parsed);
        }}
        onBlur={() => {
          focusedRef.current = false;
          setText(resolveNumberDraftOnBlur(text, safeValue));
        }}
      />
      {max !== undefined && (
        <input
          type="range"
          className="range-slider"
          aria-label={`${label} slider`}
          min={min}
          max={max}
          step={step}
          value={sliderVal}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      )}
      {error && <p className="err">{error}</p>}
    </div>
  );
}
