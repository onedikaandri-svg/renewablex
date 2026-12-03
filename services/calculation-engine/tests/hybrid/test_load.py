"""Tes unit untuk pemuatan beban CSV dan pembangkit beban sintetis deterministik."""

import numpy as np
import pytest

from app.errors import EngineError
from app.hybrid.load import generate_synthetic_load, load_profile_from_csv
from app.hybrid.time_grid import TimeConfig


class TestLoadProfileFromCSV:
    def test_loads_single_column_and_two_column_with_header(self, tmp_path):
        tc = TimeConfig(step_minutes=60)
        n = tc.steps_per_year

        one_col = tmp_path / "one.csv"
        one_col.write_text("load_kw\n" + "\n".join("100.5" for _ in range(n)), encoding="utf-8")
        p1 = load_profile_from_csv(one_col, tc)
        assert len(p1.load_kw) == n
        assert p1.total_energy_kwh == pytest.approx(n * 100.5)
        assert p1.source == "csv"

        two_col = tmp_path / "two.csv"
        two_col.write_text("hour,load_kw\n" + "\n".join(f"{i},50.0" for i in range(n)), encoding="utf-8")
        p2 = load_profile_from_csv(two_col, tc)
        assert p2.total_energy_kwh == pytest.approx(n * 50.0)

    def test_rejects_wrong_length(self):
        tc = TimeConfig(step_minutes=60)
        csv_text = "load_kw\n" + "\n".join("10.0" for _ in range(100))
        with pytest.raises(EngineError) as exc_info:
            load_profile_from_csv(csv_text, tc)
        assert exc_info.value.code == "invalid_load_length"

    def test_rejects_negative_value(self):
        tc = TimeConfig(step_minutes=60)
        rows = ["10.0"] * tc.steps_per_year
        rows[50] = "-0.1"
        csv_text = "load_kw\n" + "\n".join(rows)
        with pytest.raises(EngineError) as exc_info:
            load_profile_from_csv(csv_text, tc)
        assert exc_info.value.code == "negative_load_value"

    @pytest.mark.parametrize("bad_token", ["", "NaN", "inf"])
    def test_rejects_missing_or_non_finite_value(self, bad_token):
        tc = TimeConfig(step_minutes=60)
        rows = ["10.0"] * tc.steps_per_year
        rows[12] = bad_token
        csv_text = "load_kw\n" + "\n".join(rows)
        with pytest.raises(EngineError) as exc_info:
            load_profile_from_csv(csv_text, tc)
        assert exc_info.value.code == "non_finite_load_value"

    def test_rejects_non_numeric_cell(self):
        tc = TimeConfig(step_minutes=60)
        rows = ["10.0"] * tc.steps_per_year
        rows[5] = "abc"
        csv_text = "load_kw\n" + "\n".join(rows)
        with pytest.raises(EngineError) as exc_info:
            load_profile_from_csv(csv_text, tc)
        assert exc_info.value.code == "invalid_csv_format"


class TestSyntheticLoadProfile:
    def test_deterministic_for_same_seed_and_distinct_for_different_seed(self):
        tc = TimeConfig(step_minutes=60)
        p1 = generate_synthetic_load(base_load_kw=100.0, peak_load_kw=300.0, time_config=tc, seed=123)
        p2 = generate_synthetic_load(base_load_kw=100.0, peak_load_kw=300.0, time_config=tc, seed=123)
        p3 = generate_synthetic_load(base_load_kw=100.0, peak_load_kw=300.0, time_config=tc, seed=999)

        assert np.array_equal(p1.load_kw, p2.load_kw)
        assert not np.array_equal(p1.load_kw, p3.load_kw)
        assert np.all(p1.load_kw >= 0.0)

    def test_works_for_15_minute_resolution_and_monthly_factors(self):
        tc = TimeConfig(step_minutes=15)
        factors = [1.0] * 11 + [1.5]
        p = generate_synthetic_load(
            base_load_kw=50.0,
            peak_load_kw=100.0,
            time_config=tc,
            seed=7,
            monthly_factors=factors,
            noise_fraction=0.0,
        )
        assert len(p.load_kw) == 365 * 96
        assert np.min(p.load_kw) >= 50.0
        assert np.max(p.load_kw) > 120.0


class TestIndonesiaLoadPresets:
    def test_six_indonesia_presets_characteristics(self):
        from app.hybrid.load import INDONESIA_LOAD_PRESETS, TROPICAL_SEASONAL_PRESETS

        assert set(INDONESIA_LOAD_PRESETS.keys()) == {
            "residential_id",
            "microgrid_3t_id",
            "commercial_office_id",
            "commercial_retail_id",
            "industrial_shift_id",
            "industrial_24h_id",
        }
        assert set(TROPICAL_SEASONAL_PRESETS.keys()) == {
            "tropis_datar",
            "puncak_kemarau",
            "musim_panen_agro",
        }

        tc = TimeConfig(step_minutes=60)
        hours_floor = (np.arange(tc.steps_per_year) % tc.steps_per_day) * tc.step_minutes // 60
        wbp_mask = (hours_floor >= 18) & (hours_floor <= 21)

        # 1. residential_id: puncak jam 19:00 dan porsi WBP > 30%
        res_preset = INDONESIA_LOAD_PRESETS["residential_id"]
        p_res = generate_synthetic_load(
            base_load_kw=2500.0 * res_preset.default_base_ratio,
            peak_load_kw=2500.0,
            time_config=tc,
            preset_id="residential_id",
            noise_fraction=0.0,
        )
        hourly_avg_res = [float(np.mean(p_res.load_kw[hours_floor == hr])) for hr in range(24)]
        assert int(np.argmax(res_preset.daily_profile)) == 19
        assert int(np.argmax(hourly_avg_res)) in (18, 19)
        wbp_share_res = float(np.sum(p_res.load_kw[wbp_mask]) / np.sum(p_res.load_kw))
        assert wbp_share_res > 0.30

        # 2. commercial_office_id: turun signifikan di akhir pekan (Sabtu-Minggu)
        p_off = generate_synthetic_load(
            base_load_kw=140.0,
            peak_load_kw=1000.0,
            time_config=tc,
            preset_id="commercial_office_id",
            noise_fraction=0.0,
        )
        is_weekend = (tc.day_indices() % 7) >= 5
        weekday_mean = float(np.mean(p_off.load_kw[~is_weekend]))
        weekend_mean = float(np.mean(p_off.load_kw[is_weekend]))
        assert weekend_mean == pytest.approx(weekday_mean * 0.35, rel=1e-6)

        # 3. industrial_24h_id: Load Factor > 80%
        ind_preset = INDONESIA_LOAD_PRESETS["industrial_24h_id"]
        p_ind = generate_synthetic_load(
            base_load_kw=1000.0 * ind_preset.default_base_ratio,
            peak_load_kw=1000.0,
            time_config=tc,
            preset_id="industrial_24h_id",
            noise_fraction=0.0,
        )
        load_factor_ind = float(np.mean(p_ind.load_kw) / np.max(p_ind.load_kw))
        assert load_factor_ind > 0.80

    def test_old_preset_aliases_resolve(self):
        from app.hybrid.load import resolve_load_preset

        assert resolve_load_preset("industrial_24h").preset_id == "industrial_24h_id"
        assert resolve_load_preset("commercial_day").preset_id == "commercial_office_id"
        assert resolve_load_preset("residential_evening").preset_id == "residential_id"

    def test_monthly_kwh_scaling_mode_matches_exact_annual_energy(self):
        tc = TimeConfig(step_minutes=60)
        target_monthly = 1_500_000.0
        p = generate_synthetic_load(
            time_config=tc,
            preset_id="commercial_retail_id",
            scaling_mode="monthly_kwh",
            target_monthly_kwh=target_monthly,
            noise_fraction=0.05,
            seed=42,
        )
        assert p.total_energy_kwh == pytest.approx(12.0 * target_monthly, rel=1e-6)
        assert p.peak_kw > 0.0
        assert p.metadata["scaling_mode"] == "monthly_kwh"

