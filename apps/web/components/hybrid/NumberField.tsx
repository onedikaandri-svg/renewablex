"use client";

import { useEffect, useRef, useState } from "react";
import { parseNumberDraft, resolveNumberDraftOnBlur } from "@/lib/economics-helpers";
import { formatCompactCurrency, formatNumber } from "@/lib/format";
import type { LangCode } from "@/lib/preferences";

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

interface FormattedMoneyFieldProps {
  id: string;
  label: string;
  value: number;
  onValue: (value: number) => void;
  currency?: string;
  lang?: LangCode;
  min?: number;
  showCompactHint?: boolean;
  prefix?: string;
  suffix?: string;
}

export function formatEditableNumber(value: number, lang: LangCode): string {
  if (!Number.isFinite(value) || value === 0) return "0";
  const raw = String(value);
  return lang === "id" ? raw.replace(".", ",") : raw;
}

export function parseFormattedNumberInput(raw: string, lang: LangCode): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let cleaned = trimmed.replace(/\s+/g, "");
  if (lang === "id") {
    // Pada locale ID, titik adalah pemisah ribuan dan koma adalah desimal.
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  } else {
    // Pada locale EN/JA, koma adalah pemisah ribuan dan titik adalah desimal.
    cleaned = cleaned.replace(/,/g, "");
  }
  if (!/^-?\d*(\.\d*)?$/.test(cleaned) || cleaned === "-" || cleaned === ".") return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

// Input nominal uang dengan pemisah ribuan otomatis saat tidak difokuskan dan pratinjau skala opsional.
export function FormattedMoneyField({
  id,
  label,
  value,
  onValue,
  currency = "IDR",
  lang = "id",
  min = 0,
  showCompactHint = false,
  prefix,
  suffix,
}: FormattedMoneyFieldProps) {
  const [text, setText] = useState(() => formatNumber(value, lang, 2));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setText(formatNumber(value, lang, 2));
    }
  }, [value, lang]);

  const inputEl = (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      style={{ fontVariantNumeric: "tabular-nums" }}
      value={text}
      onFocus={() => {
        focusedRef.current = true;
        setText(formatEditableNumber(value, lang));
      }}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        const parsed = parseFormattedNumberInput(next, lang);
        if (parsed !== null && parsed >= min) {
          onValue(parsed);
        }
      }}
      onBlur={() => {
        focusedRef.current = false;
        const parsed = parseFormattedNumberInput(text, lang);
        const finalVal = parsed !== null && parsed >= min ? parsed : value;
        if (finalVal !== value) onValue(finalVal);
        setText(formatNumber(finalVal, lang, 2));
      }}
    />
  );

  return (
    <div className="fld">
      <label htmlFor={id}>{label}</label>
      {prefix || suffix ? (
        <div className="money-input-wrap">
          {prefix && (
            <span className="money-affix money-prefix" aria-hidden="true">
              {prefix}
            </span>
          )}
          {inputEl}
          {suffix && (
            <span className="money-affix money-suffix" aria-hidden="true">
              {suffix}
            </span>
          )}
        </div>
      ) : (
        inputEl
      )}
      {showCompactHint && value >= 1_000_000 && (
        <p className="note tabular-nums" style={{ marginTop: "0.2rem" }}>
          = {formatCompactCurrency(value, currency, lang)}
        </p>
      )}
    </div>
  );
}
