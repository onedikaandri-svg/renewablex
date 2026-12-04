"use client";

import { FormattedMoneyField } from "@/components/hybrid/NumberField";
import type { LangCode } from "@/lib/preferences";

export interface NumericUnitInputProps {
  id: string;
  label: string;
  value: number;
  onValue: (value: number) => void;
  currency?: string;
  lang?: LangCode;
  min?: number;
  prefix?: string;
  suffix?: string;
  showCompactHint?: boolean;
}

/**
 * Komponen input angka berpemisah ribuan terpusat dengan prefix mata uang di kiri
 * dan suffix satuan teknik di kanan. State selalu menyimpan tipe `number` murni.
 */
export default function NumericUnitInput({
  id,
  label,
  value,
  onValue,
  currency = "IDR",
  lang = "id",
  min = 0,
  prefix,
  suffix,
  showCompactHint = true,
}: NumericUnitInputProps) {
  return (
    <FormattedMoneyField
      id={id}
      label={label}
      value={value}
      onValue={onValue}
      currency={currency}
      lang={lang}
      min={min}
      prefix={prefix}
      suffix={suffix}
      showCompactHint={showCompactHint}
    />
  );
}
