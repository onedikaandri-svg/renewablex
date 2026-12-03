"""Pemuat dan pembangkit profil beban listrik dengan validasi ketat."""

import csv
from dataclasses import dataclass, field
import io
import math
from pathlib import Path
from typing import Any

import numpy as np

from app.errors import EngineError
from app.hybrid.time_grid import TimeConfig

# Faktor bentuk beban harian 24 jam bawaan (0..1) untuk pembangkit profil sintetis.
_DEFAULT_DAILY_SHAPE_24: tuple[float, ...] = (
    0.10, 0.08, 0.06, 0.06, 0.08, 0.15,
    0.35, 0.58, 0.78, 0.90, 0.96, 1.00,
    0.95, 0.97, 0.94, 0.88, 0.76, 0.65,
    0.58, 0.50, 0.42, 0.30, 0.20, 0.14,
)


@dataclass(frozen=True)
class LoadShapePreset:
    """Definisi preset pola beban harian standar kelistrikan Indonesia."""

    preset_id: str
    default_base_ratio: float
    weekend_factor: float
    daily_profile: tuple[float, ...]


INDONESIA_LOAD_PRESETS: dict[str, LoadShapePreset] = {
    "residential_id": LoadShapePreset(
        preset_id="residential_id",
        default_base_ratio=0.12,
        weekend_factor=1.00,
        daily_profile=(
            0.14, 0.12, 0.12, 0.12, 0.16, 0.30,
            0.38, 0.34, 0.30, 0.32, 0.35, 0.38,
            0.42, 0.40, 0.38, 0.42, 0.50, 0.70,
            0.95, 1.00, 0.92, 0.78, 0.48, 0.26,
        ),
    ),
    "microgrid_3t_id": LoadShapePreset(
        preset_id="microgrid_3t_id",
        default_base_ratio=0.15,
        weekend_factor=0.96,
        daily_profile=(
            0.18, 0.16, 0.15, 0.15, 0.20, 0.36,
            0.48, 0.52, 0.54, 0.56, 0.58, 0.58,
            0.54, 0.54, 0.55, 0.58, 0.66, 0.80,
            0.98, 1.00, 0.95, 0.82, 0.52, 0.30,
        ),
    ),
    "commercial_office_id": LoadShapePreset(
        preset_id="commercial_office_id",
        default_base_ratio=0.14,
        weekend_factor=0.35,
        daily_profile=(
            0.15, 0.14, 0.14, 0.14, 0.15, 0.18,
            0.30, 0.62, 0.88, 0.96, 1.00, 0.98,
            0.86, 0.96, 1.00, 0.98, 0.90, 0.62,
            0.35, 0.26, 0.22, 0.18, 0.16, 0.15,
        ),
    ),
    "commercial_retail_id": LoadShapePreset(
        preset_id="commercial_retail_id",
        default_base_ratio=0.26,
        weekend_factor=1.00,
        daily_profile=(
            0.30, 0.28, 0.26, 0.26, 0.28, 0.32,
            0.40, 0.52, 0.68, 0.84, 0.94, 0.98,
            1.00, 1.00, 0.98, 0.96, 0.95, 0.96,
            0.98, 0.96, 0.88, 0.68, 0.44, 0.34,
        ),
    ),
    "industrial_shift_id": LoadShapePreset(
        preset_id="industrial_shift_id",
        default_base_ratio=0.20,
        weekend_factor=0.45,
        daily_profile=(
            0.22, 0.20, 0.20, 0.20, 0.22, 0.28,
            0.58, 0.88, 0.96, 1.00, 1.00, 0.96,
            0.78, 0.96, 1.00, 0.98, 0.95, 0.90,
            0.86, 0.82, 0.76, 0.62, 0.36, 0.25,
        ),
    ),
    "industrial_24h_id": LoadShapePreset(
        preset_id="industrial_24h_id",
        default_base_ratio=0.78,
        weekend_factor=0.95,
        daily_profile=(
            0.80, 0.79, 0.78, 0.78, 0.79, 0.82,
            0.86, 0.92, 0.96, 1.00, 1.00, 0.98,
            0.93, 0.97, 1.00, 0.98, 0.96, 0.94,
            0.92, 0.90, 0.88, 0.86, 0.84, 0.82,
        ),
    ),
}

LOAD_PRESET_ALIASES: dict[str, str] = {
    "industrial_24h": "industrial_24h_id",
    "commercial_day": "commercial_office_id",
    "residential_evening": "residential_id",
}

TROPICAL_SEASONAL_PRESETS: dict[str, tuple[float, ...]] = {
    "tropis_datar": (1.00,) * 12,
    "puncak_kemarau": (0.98, 0.98, 0.99, 1.00, 1.01, 1.02, 1.04, 1.07, 1.08, 1.06, 1.01, 0.99),
    "musim_panen_agro": (0.88, 0.88, 0.92, 0.95, 0.98, 1.02, 1.06, 1.10, 1.12, 1.10, 1.04, 0.95),
}


def resolve_load_preset(preset_id: str | None) -> LoadShapePreset | None:
    """Mengembalikan definisi preset dari ID standar Indonesia maupun alias lama."""
    if preset_id is None or preset_id == "" or preset_id == "engine_default":
        return None
    canonical = LOAD_PRESET_ALIASES.get(preset_id, preset_id)
    if canonical not in INDONESIA_LOAD_PRESETS:
        raise EngineError("invalid_load_parameters", f"Preset profil beban tidak dikenal: '{preset_id}'.")
    return INDONESIA_LOAD_PRESETS[canonical]


@dataclass(frozen=True)
class LoadProfile:
    """Deret beban listrik (kW) yang sudah divalidasi sepanjang langkah simulasi."""

    load_kw: np.ndarray
    time_config: TimeConfig
    source: str
    metadata: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        expected = self.time_config.steps_per_year
        if not isinstance(self.load_kw, np.ndarray) or self.load_kw.ndim != 1:
            raise EngineError("invalid_load_format", "Deret beban harus berupa array 1 dimensi.")
        if len(self.load_kw) != expected:
            raise EngineError(
                "invalid_load_length",
                f"Panjang deret beban harus {expected}, diterima {len(self.load_kw)}.",
            )
        if not np.all(np.isfinite(self.load_kw)):
            raise EngineError(
                "non_finite_load_value",
                "Deret beban mengandung nilai kosong, NaN, atau tidak terhingga.",
            )
        if np.any(self.load_kw < 0):
            raise EngineError(
                "negative_load_value",
                "Deret beban tidak boleh mengandung nilai negatif.",
            )

    @property
    def total_energy_kwh(self) -> float:
        return float(np.sum(self.load_kw) * self.time_config.step_hours)

    @property
    def peak_kw(self) -> float:
        return float(np.max(self.load_kw))


def _is_float_token(token: str) -> bool:
    try:
        float(token)
        return True
    except ValueError:
        return False


def _select_load_column(rows: list[list[str]]) -> tuple[int, list[list[str]]]:
    first_row = [cell.strip() for cell in rows[0]]
    if len(first_row) == 1:
        if _is_float_token(first_row[0]):
            return 0, rows
        return 0, rows[1:]

    # Jika ada header teks, cari kolom bernama load_kw atau pakai kolom kedua untuk 2 kolom.
    has_header = not all(_is_float_token(cell) for cell in first_row)
    if has_header:
        lowered = [c.lower() for c in first_row]
        if "load_kw" in lowered:
            return lowered.index("load_kw"), rows[1:]
        if len(first_row) == 2:
            return 1, rows[1:]
        raise EngineError(
            "invalid_csv_format",
            "CSV memiliki lebih dari 2 kolom tanpa kolom bernama 'load_kw'.",
        )

    if len(first_row) == 2:
        return 1, rows
    raise EngineError(
        "invalid_csv_format",
        "CSV tanpa header hanya mendukung 1 kolom (load_kw) atau 2 kolom (waktu, load_kw).",
    )


def load_profile_from_csv(source: Path | str, time_config: TimeConfig) -> LoadProfile:
    """Membaca deret beban dari berkas CSV atau string CSV dan memvalidasi isi serta panjangnya."""
    if isinstance(source, Path):
        csv_text = source.read_text(encoding="utf-8")
        source_label = str(source)
    elif "\n" not in source and "\r" not in source:
        path = Path(source)
        csv_text = path.read_text(encoding="utf-8")
        source_label = str(path)
    else:
        csv_text = source
        source_label = "inline_csv"

    reader = csv.reader(io.StringIO(csv_text))
    rows = list(reader)
    # Abaikan baris kosong hanya di awal atau akhir berkas; baris kosong di tengah dihitung nilai hilang.
    while rows and not any(cell.strip() for cell in rows[0]):
        rows.pop(0)
    while rows and not any(cell.strip() for cell in rows[-1]):
        rows.pop()
    if not rows:
        raise EngineError("invalid_csv_format", "Berkas CSV beban kosong.")

    col_idx, data_rows = _select_load_column(rows)
    if len(data_rows) != time_config.steps_per_year:
        raise EngineError(
            "invalid_load_length",
            f"Jumlah baris data beban harus {time_config.steps_per_year}, ditemukan {len(data_rows)}.",
        )

    values: list[float] = []
    for line_no, row in enumerate(data_rows, start=1):
        if len(row) == 0 and col_idx == 0:
            raw = ""
        elif len(row) <= col_idx:
            raise EngineError(
                "invalid_csv_format",
                f"Baris data ke-{line_no} tidak memiliki kolom beban.",
            )
        else:
            raw = row[col_idx].strip()
        if raw == "":
            raise EngineError(
                "non_finite_load_value",
                f"Nilai beban kosong pada baris data ke-{line_no}.",
            )
        try:
            val = float(raw)
        except ValueError as exc:
            raise EngineError(
                "invalid_csv_format",
                f"Nilai beban tidak valid pada baris data ke-{line_no}: '{raw}'.",
            ) from exc
        if not math.isfinite(val):
            raise EngineError(
                "non_finite_load_value",
                f"Nilai beban tidak terhingga atau NaN pada baris data ke-{line_no}.",
            )
        if val < 0:
            raise EngineError(
                "negative_load_value",
                f"Nilai beban negatif pada baris data ke-{line_no}: {val}.",
            )
        values.append(val)

    return LoadProfile(
        load_kw=np.array(values, dtype=np.float64),
        time_config=time_config,
        source="csv",
        metadata={"origin": source_label},
    )


def generate_synthetic_load(
    base_load_kw: float | None = None,
    peak_load_kw: float | None = None,
    time_config: TimeConfig | None = None,
    seed: int = 42,
    daily_profile: list[float] | tuple[float, ...] | None = None,
    monthly_factors: list[float] | tuple[float, ...] | None = None,
    noise_fraction: float = 0.05,
    *,
    preset_id: str | None = None,
    weekend_factor: float | None = None,
    scaling_mode: str = "peak_kw",
    target_monthly_kwh: float | None = None,
) -> LoadProfile:
    """Membangun profil beban deterministik dari beban dasar, pola harian, musiman, dan seed."""
    if time_config is None:
        time_config = TimeConfig()

    if scaling_mode not in ("peak_kw", "monthly_kwh"):
        raise EngineError("invalid_load_parameters", "scaling_mode harus berupa 'peak_kw' atau 'monthly_kwh'.")

    if not math.isfinite(noise_fraction) or not 0.0 <= noise_fraction < 1.0:
        raise EngineError(
            "invalid_load_parameters",
            "noise_fraction harus berada antara 0 dan kurang dari 1.",
        )

    preset = resolve_load_preset(preset_id)
    eff_weekend_factor = preset.weekend_factor if (weekend_factor is None and preset is not None) else (1.0 if weekend_factor is None else float(weekend_factor))
    if not math.isfinite(eff_weekend_factor) or eff_weekend_factor < 0.0:
        raise EngineError("invalid_load_parameters", "weekend_factor harus terhingga dan tidak negatif.")

    use_min_max_norm = daily_profile is not None or preset is not None
    raw_shape = (
        daily_profile
        if daily_profile is not None
        else (preset.daily_profile if preset is not None else _DEFAULT_DAILY_SHAPE_24)
    )
    shape_24 = np.array(raw_shape, dtype=np.float64)
    if shape_24.ndim != 1 or len(shape_24) != 24 or not np.all(np.isfinite(shape_24)) or np.any(shape_24 < 0):
        raise EngineError(
            "invalid_load_parameters",
            "daily_profile harus berisi tepat 24 angka non-negatif yang terhingga.",
        )

    min_shape = float(np.min(shape_24))
    max_shape = float(np.max(shape_24))
    if use_min_max_norm:
        if max_shape > min_shape:
            shape_24 = (shape_24 - min_shape) / (max_shape - min_shape)
        elif max_shape > 0:
            shape_24 = np.ones_like(shape_24)
        else:
            shape_24 = np.zeros_like(shape_24)
    elif max_shape > 0:
        # Pertahankan pembagian max_shape untuk default mesin lama agar kasus acuan identik.
        shape_24 = shape_24 / max_shape

    if monthly_factors is None:
        month_scale = np.ones(12, dtype=np.float64)
    else:
        month_scale = np.array(monthly_factors, dtype=np.float64)
        if (
            month_scale.ndim != 1
            or len(month_scale) != 12
            or not np.all(np.isfinite(month_scale))
            or np.any(month_scale < 0)
        ):
            raise EngineError(
                "invalid_load_parameters",
                "monthly_factors harus berisi tepat 12 angka non-negatif yang terhingga.",
            )

    # Interpolasi siklik pola 24 jam agar mendukung langkah 60, 30, maupun 15 menit secara halus.
    hours = time_config.hour_of_day()
    hour_knots = np.arange(25, dtype=np.float64)
    shape_knots = np.append(shape_24, shape_24[0])
    daily_factors = np.interp(hours, hour_knots, shape_knots)

    months = time_config.month_indices() - 1
    seasonal_factors = month_scale[months]

    is_weekend = (time_config.day_indices() % 7) >= 5
    weekend_scale = np.where(is_weekend, eff_weekend_factor, 1.0)

    if scaling_mode == "monthly_kwh":
        if target_monthly_kwh is None or not math.isfinite(target_monthly_kwh) or target_monthly_kwh <= 0.0:
            raise EngineError(
                "invalid_load_parameters",
                "target_monthly_kwh harus lebih besar dari 0 untuk scaling_mode 'monthly_kwh'.",
            )
        if base_load_kw is not None and peak_load_kw is not None and peak_load_kw > 0.0 and base_load_kw >= 0.0:
            base_ratio = min(max(float(base_load_kw) / float(peak_load_kw), 0.0), 1.0)
        elif preset is not None:
            base_ratio = preset.default_base_ratio
        else:
            base_ratio = (min_shape / max_shape) if max_shape > 0.0 else 0.15

        unit_clean = (base_ratio + (1.0 - base_ratio) * daily_factors) * seasonal_factors * weekend_scale
        if noise_fraction > 0:
            rng = np.random.default_rng(seed)
            multipliers = rng.normal(loc=1.0, scale=noise_fraction, size=time_config.steps_per_year)
            unit_load = np.maximum(unit_clean * multipliers, 0.0)
        else:
            unit_load = np.maximum(unit_clean, 0.0)

        unit_annual_kwh = float(np.sum(unit_load) * time_config.step_hours)
        if unit_annual_kwh <= 0.0:
            raise EngineError("invalid_load_parameters", "Profil beban tidak dapat diskalakan karena total energi nol.")
        scale = (float(target_monthly_kwh) * 12.0) / unit_annual_kwh
        load_kw = unit_load * scale
        eff_base_kw = float(np.min(load_kw))
        eff_peak_kw = float(np.max(load_kw))
    else:
        if base_load_kw is None or not math.isfinite(base_load_kw) or base_load_kw < 0:
            raise EngineError("negative_load_value", "base_load_kw harus terhingga dan tidak negatif.")
        if peak_load_kw is None or not math.isfinite(peak_load_kw) or peak_load_kw < base_load_kw:
            raise EngineError(
                "invalid_load_parameters",
                "peak_load_kw harus lebih besar atau sama dengan base_load_kw.",
            )
        clean_kw = (base_load_kw + (peak_load_kw - base_load_kw) * daily_factors) * seasonal_factors * weekend_scale
        if noise_fraction > 0:
            rng = np.random.default_rng(seed)
            multipliers = rng.normal(loc=1.0, scale=noise_fraction, size=time_config.steps_per_year)
            load_kw = np.maximum(clean_kw * multipliers, 0.0)
        else:
            load_kw = np.maximum(clean_kw, 0.0)
        eff_base_kw = float(base_load_kw)
        eff_peak_kw = float(peak_load_kw)

    return LoadProfile(
        load_kw=load_kw,
        time_config=time_config,
        source="synthetic",
        metadata={
            "base_load_kw": eff_base_kw,
            "peak_load_kw": eff_peak_kw,
            "seed": int(seed),
            "noise_fraction": float(noise_fraction),
            "weekend_factor": float(eff_weekend_factor),
            "scaling_mode": scaling_mode,
            "preset_id": preset.preset_id if preset is not None else preset_id,
            "target_monthly_kwh": float(target_monthly_kwh) if target_monthly_kwh is not None else None,
        },
    )
