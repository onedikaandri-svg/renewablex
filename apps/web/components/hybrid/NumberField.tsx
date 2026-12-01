"use client";

import { useEffect, useRef, useState } from "react";
import { parseNumberDraft, resolveNumberDraftOnBlur } from "@/lib/economics-helpers";

interface NumberFieldProps {
  id: string;
  label: string;
  value: number;
  onValue: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
}

// Input angka yang boleh dikosongkan selama diedit. Nilai tersimpan hanya berubah saat teks berisi angka valid.
export function NumberField({ id, label, value, onValue, min, max, step }: NumberFieldProps) {
  const [text, setText] = useState(() => String(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setText(String(value));
  }, [value]);

  return (
    <div className="fld">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={text}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onChange={(e) => {
          setText(e.target.value);
          const parsed = parseNumberDraft(e.target.value);
          if (parsed !== null) onValue(parsed);
        }}
        onBlur={() => {
          focusedRef.current = false;
          setText(resolveNumberDraftOnBlur(text, value));
        }}
      />
    </div>
  );
}

interface NullableNumberFieldProps {
  id: string;
  label: string;
  value: number | null;
  onValue: (value: number | null) => void;
  placeholder: string;
  min?: number;
  max?: number;
  step?: number;
}

// Varian yang memang boleh kosong. Teks kosong berarti null, bukan 0.
export function NullableNumberField({ id, label, value, onValue, placeholder, min, max, step }: NullableNumberFieldProps) {
  const [text, setText] = useState(() => (value === null ? "" : String(value)));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setText(value === null ? "" : String(value));
  }, [value]);

  return (
    <div className="fld">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={text}
        placeholder={placeholder}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value.trim() === "") {
            onValue(null);
            return;
          }
          const parsed = parseNumberDraft(e.target.value);
          if (parsed !== null) onValue(parsed);
        }}
        onBlur={() => {
          focusedRef.current = false;
          if (text.trim() !== "") {
            setText(value === null ? "" : resolveNumberDraftOnBlur(text, value));
          }
        }}
      />
    </div>
  );
}
