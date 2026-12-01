"use client";

import { useState } from "react";
import { formatFixed, formatNumber } from "@/lib/format";
import {
  KCAL_PER_KG_TO_MJ_PER_KG,
  KCAL_PER_KWH_TO_KJ_PER_KWH,
  computeBiomassPreview,
} from "@/lib/biomass-preview";
import type { BiomassPresetId, HybridProjectConfig } from "@/lib/hybrid-types";
import { usePreferences } from "@/lib/preferences";

type BiomassConfig = HybridProjectConfig["components"]["biomass"];

// Salinan tampilan dari BIOMASS_FUEL_PRESETS di engine (LHV kondisi terima, MJ/kg), hanya untuk pratinjau.
const PRESET_LHV_MJ_PER_KG: Record<BiomassPresetId, number | null> = {
  efb: 8.5,
  pks: 16.5,
  wood_pellet: 17.5,
  woodchip: 12.2,
  rice_husk: 13.5,
  custom: null,
} as Record<BiomassPresetId, number | null>;

const CONSERVATIVE = {
  auxiliary_consumption_fraction: 0.1,
  plant_heat_rate_kj_per_kwh: 4300 * KCAL_PER_KWH_TO_KJ_PER_KWH,
  lhv_mj_per_kg: 1791 * KCAL_PER_KG_TO_MJ_PER_KG,
  supply_period: "unlimited" as const,
};

const trimNumber = (v: number, digits: number) => Number(v.toFixed(digits));

export default function BiomassConservativeFields({
  biomass,
  onPatch,
}: {
  biomass: BiomassConfig;
  onPatch: (patch: Partial<BiomassConfig>) => void;
}) {
  const { lang } = usePreferences();
  const [hrUnit, setHrUnit] = useState<"kcal" | "kj">("kcal");
  const [lhvUnit, setLhvUnit] = useState<"kcal" | "mj">("kcal");

  const aux = biomass.auxiliary_consumption_fraction ?? 0;
  const hrKj = biomass.plant_heat_rate_kj_per_kwh ?? null;
  const lhvMj = biomass.lhv_mj_per_kg ?? null;

  const moistureOverridden = biomass.moisture_fraction !== null;
  const effectiveLhv = lhvMj ?? (moistureOverridden ? null : PRESET_LHV_MJ_PER_KG[biomass.fuel_preset] ?? null);

  const preview = computeBiomassPreview({
    grossKw: biomass.rated_capacity_kw,
    auxFraction: aux,
    heatRateKjPerKwh: hrKj,
    lhvMjPerKg: effectiveLhv,
    supplyPeriod: biomass.supply_period,
    supplyLimitTons: biomass.supply_limit_tons,
  });

  const hrDisplay = hrKj === null ? "" : hrUnit === "kcal" ? trimNumber(hrKj / KCAL_PER_KWH_TO_KJ_PER_KWH, 2) : trimNumber(hrKj, 2);
  const lhvDisplay =
    lhvMj === null ? "" : lhvUnit === "kcal" ? trimNumber(lhvMj / KCAL_PER_KG_TO_MJ_PER_KG, 1) : trimNumber(lhvMj, 3);

  const periodLabel = { daily: "hari", monthly: "bulan", annual: "tahun" } as const;

  return (
    <div className="bio-conservative">
      <button
        type="button"
        className="btn btn-sm ghost"
        onClick={() => onPatch({ ...CONSERVATIVE })}
        title="Mengisi pemakaian sendiri 10%, heat rate 4.300 kcal/kWh, LHV 1.791 kcal/kg, pasokan tak terbatas"
      >
        Terapkan Profil Konservatif (Standar)
      </button>

      <div className="fld">
        <label htmlFor="bio-aux">Pemakaian Sendiri / Auxiliary (%)</label>
        <input
          id="bio-aux"
          type="number"
          className="tabular-nums"
          min={0}
          max={40}
          step="0.5"
          value={trimNumber(aux * 100, 2)}
          onChange={(e) => {
            const v = Number(e.target.value) / 100;
            if (Number.isFinite(v)) onPatch({ auxiliary_consumption_fraction: Math.min(Math.max(v, 0), 0.4) });
          }}
        />
        <p className="note tabular-nums" aria-live="polite">
          Pemakaian Sendiri: {formatNumber(preview.auxKw, lang, 1)} kW | Kapasitas Neto: {formatNumber(preview.netKw, lang, 1)} kW
        </p>
      </div>

      <div className="grid-2">
        <div className="fld">
          <label htmlFor="bio-hr">Plant Heat Rate (kosong = ikuti kurva sampel)</label>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              id="bio-hr"
              type="number"
              className="tabular-nums"
              min={0}
              step="any"
              placeholder="Sesuai sampel"
              value={hrDisplay}
              onChange={(e) => {
                if (e.target.value === "") {
                  onPatch({ plant_heat_rate_kj_per_kwh: null });
                  return;
                }
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onPatch({ plant_heat_rate_kj_per_kwh: hrUnit === "kcal" ? v * KCAL_PER_KWH_TO_KJ_PER_KWH : v });
                }
              }}
            />
            <select aria-label="Satuan heat rate" value={hrUnit} onChange={(e) => setHrUnit(e.target.value as "kcal" | "kj")}>
              <option value="kcal">kcal/kWh</option>
              <option value="kj">kJ/kWh</option>
            </select>
          </div>
          <p className="note tabular-nums">
            {preview.netEfficiency !== null
              ? `Efisiensi neto ekuivalen: ${formatFixed(preview.netEfficiency * 100, lang, 1)}%`
              : "Efisiensi neto mengikuti kurva sampel pembangkit."}
          </p>
        </div>

        <div className="fld">
          <label htmlFor="bio-lhv">Biomass LHV (kosong = ikuti preset)</label>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              id="bio-lhv"
              type="number"
              className="tabular-nums"
              min={0}
              step="any"
              placeholder="Sesuai preset"
              value={lhvDisplay}
              onChange={(e) => {
                if (e.target.value === "") {
                  onPatch({ lhv_mj_per_kg: null });
                  return;
                }
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onPatch({ lhv_mj_per_kg: lhvUnit === "kcal" ? v * KCAL_PER_KG_TO_MJ_PER_KG : v });
                }
              }}
            />
            <select aria-label="Satuan LHV" value={lhvUnit} onChange={(e) => setLhvUnit(e.target.value as "kcal" | "mj")}>
              <option value="kcal">kcal/kg</option>
              <option value="mj">MJ/kg</option>
            </select>
          </div>
          {lhvMj !== null && (
            <p className="note tabular-nums">
              {formatFixed(lhvMj, lang, 3)} MJ/kg = {formatNumber(lhvMj / KCAL_PER_KG_TO_MJ_PER_KG, lang, 0)} kcal/kg
            </p>
          )}
        </div>
      </div>

      <div className="inspector-preview-box" role="group" aria-label="Pratinjau konsumsi bahan bakar">
        <p className="inspector-preview-title">Pratinjau Input Biomass</p>
        {preview.sfcKgPerKwh !== null && preview.tonsPerHour !== null && preview.tonsPerMonth !== null ? (
          <div className="inspector-preview-grid">
            <div className="inspector-preview-metric">
              <span>Kapasitas Neto</span>
              <strong>{formatNumber(preview.netKw, lang, 1)} kW</strong>
            </div>
            <div className="inspector-preview-metric">
              <span>Fuel Consumption Rate</span>
              <strong>{formatFixed(preview.sfcKgPerKwh, lang, 2)} kg/kWh</strong>
            </div>
            <div className="inspector-preview-metric">
              <span>Estimasi Konsumsi Penuh</span>
              <strong>
                {formatFixed(preview.tonsPerHour, lang, 2)} ton/jam ({formatNumber(preview.tonsPerMonth, lang, 0)} ton/bln)
              </strong>
            </div>
          </div>
        ) : (
          <p className="note" style={{ margin: 0 }}>
            {moistureOverridden && lhvMj === null
              ? "LHV efektif akan dikoreksi otomatis oleh engine berdasarkan kadar air saat simulasi dijalankan."
              : "Isi Plant Heat Rate dan LHV untuk melihat konsumsi bahan bakar."}
          </p>
        )}
        {preview.quotaShortfall && preview.requiredTonsPerPeriod !== null && biomass.supply_period !== "unlimited" && (
          <p role="status" className="note" style={{ color: "var(--warntext)", marginTop: "0.5rem" }}>
            Kuota {formatNumber(biomass.supply_limit_tons, lang, 0)} ton/{periodLabel[biomass.supply_period]} lebih kecil dari
            kebutuhan beban penuh ({formatNumber(preview.requiredTonsPerPeriod, lang, 0)} ton). Output Biomass akan dibatasi
            oleh kuota pasokan.
          </p>
        )}
        <p className="inspector-preview-note">Estimasi pratinjau input, bukan hasil simulasi</p>
      </div>
    </div>
  );
}
