"use client";

import Link from "next/link";
import { Component, type ErrorInfo, type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { IconChevronLeft, IconEye, IconLock, IconRefreshCw } from "@/components/Icons";
import SystemSchematicSvg from "@/components/hybrid/SystemSchematicSvg";
import { fetchAdminJson, type AdminMeResponse } from "@/lib/admin-client";
import type { AdminProjectInspectSnapshot } from "@/lib/admin-project-inspector-service";
import { canInspectAdminProjects, formatAdminDateTime, getPlatformRoleLabel } from "@/lib/admin-ui-helpers";
import { useAuth } from "@/lib/auth-context";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import { getSupabaseClient } from "@/lib/supabase-client";

interface AdminProjectInspectorClientProps {
  projectId: string;
}

const MIN_REASON_LENGTH = 5;
const numberFormatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const integerFormatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const percentFormatter = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatCurrency(value: number, currencyCode: string): string {
  const code = currencyCode === "USD" ? "USD" : "IDR";
  try {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: code,
      maximumFractionDigits: code === "IDR" ? 0 : 2,
    }).format(value);
  } catch {
    return `${code} ${numberFormatter.format(value)}`;
  }
}

/**
 * Memastikan configJson memenuhi struktur minimal HybridProjectConfig sebelum
 * diteruskan ke SystemSchematicSvg agar proyek lama tidak menyebabkan crash.
 */
function isRenderableHybridConfig(raw: unknown): raw is HybridProjectConfig {
  if (!isRecord(raw)) {
    return false;
  }
  if (!isRecord(raw.project) || !isRecord(raw.simulation) || !isRecord(raw.components)) {
    return false;
  }
  if (!isRecord(raw.load_profile) || !isRecord(raw.finance)) {
    return false;
  }
  const projectName = asString(raw.project.project_name);
  const currencyCode = raw.project.currency_code;
  const dispatchStrategy = asString(raw.simulation.dispatch_strategy);
  if (!projectName || (currencyCode !== "IDR" && currencyCode !== "USD") || !dispatchStrategy) {
    return false;
  }
  if (!isRecord(raw.simulation.dispatch_params)) {
    return false;
  }
  const { pv, bess, biomass, diesel } = raw.components;
  if (!isRecord(pv) || !isRecord(bess) || !isRecord(biomass) || !isRecord(diesel)) {
    return false;
  }
  if (typeof biomass.fuel_preset !== "string") {
    return false;
  }
  if (asNumber(raw.load_profile.peak_load_kw) === null) {
    return false;
  }
  if (asNumber(raw.finance.grid_import_tariff_per_kwh) === null) {
    return false;
  }
  return true;
}

function asSchematicResult(summaryJson: Record<string, unknown> | null | undefined): HybridSimulateResponse | null {
  if (!summaryJson || !isRecord(summaryJson.summary)) {
    return null;
  }
  const summary = summaryJson.summary;
  if (
    asNumber(summary.total_load_kwh) === null ||
    asNumber(summary.pv_generation_kwh) === null ||
    asNumber(summary.served_load_kwh) === null
  ) {
    return null;
  }
  return summaryJson as unknown as HybridSimulateResponse;
}

interface SchematicBoundaryProps {
  children: ReactNode;
}

interface SchematicBoundaryState {
  hasError: boolean;
}

class SchematicErrorBoundary extends Component<SchematicBoundaryProps, SchematicBoundaryState> {
  state: SchematicBoundaryState = { hasError: false };

  static getDerivedStateFromError(): SchematicBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[AdminProjectInspectorClient] Schematic render error:", error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="state" role="status">
          <p className="note" style={{ margin: 0 }}>
            Pratinjau skema sistem tidak dapat dirender untuk konfigurasi proyek ini.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

interface ConfigSummary {
  locationLabel: string;
  peakLoadLabel: string;
  loadModeLabel: string;
  topologyModeLabel: string;
  dispatchLabel: string;
  financialModeLabel: string;
  currencyCode: string;
  activeComponents: string[];
}

function extractConfigSummary(configJson: Record<string, unknown>): ConfigSummary {
  const projectObj = isRecord(configJson.project) ? configJson.project : {};
  const simulationObj = isRecord(configJson.simulation) ? configJson.simulation : {};
  const componentsObj = isRecord(configJson.components) ? configJson.components : {};
  const loadObj = isRecord(configJson.load_profile) ? configJson.load_profile : {};
  const financeObj = isRecord(configJson.finance) ? configJson.finance : {};

  const lat = asNumber(projectObj.latitude);
  const lon = asNumber(projectObj.longitude);
  const tz = asString(projectObj.timezone);
  const locationParts: string[] = [];
  if (lat !== null && lon !== null) {
    locationParts.push(`${lat.toFixed(4)}, ${lon.toFixed(4)}`);
  }
  if (tz) {
    locationParts.push(tz);
  }

  const peakLoadKw = asNumber(loadObj.peak_load_kw);
  const loadMode = asString(loadObj.mode);
  const topologyMode = asString(simulationObj.topology_mode);
  const dispatchStrategy = asString(simulationObj.dispatch_strategy);
  const revenueMode = asString(financeObj.revenue_mode);
  const taxModel = asString(financeObj.tax_model);
  const currencyCode = asString(projectObj.currency_code) ?? "IDR";

  const financialParts: string[] = [];
  if (revenueMode === "avoided_cost") {
    financialParts.push("Penghematan Biaya (Avoided Cost)");
  } else if (revenueMode === "ppa_generation") {
    financialParts.push("PPA Penjualan Energi");
  } else if (revenueMode) {
    financialParts.push(revenueMode);
  }
  if (taxModel === "after_tax") {
    financialParts.push("Setelah Pajak");
  } else if (taxModel === "pre_tax") {
    financialParts.push("Sebelum Pajak");
  }

  const activeComponents: string[] = [];
  const pvObj = isRecord(componentsObj.pv) ? componentsObj.pv : null;
  if (pvObj?.enabled) {
    const kwp = asNumber(pvObj.capacity_kwp);
    activeComponents.push(kwp !== null ? `PV ${numberFormatter.format(kwp)} kWp` : "PV Aktif");
  }
  const bessObj = isRecord(componentsObj.bess) ? componentsObj.bess : null;
  if (bessObj?.enabled) {
    const kwh = asNumber(bessObj.nominal_capacity_kwh);
    activeComponents.push(kwh !== null ? `BESS ${numberFormatter.format(kwh)} kWh` : "BESS Aktif");
  }
  const biomassObj = isRecord(componentsObj.biomass) ? componentsObj.biomass : null;
  if (biomassObj?.enabled) {
    const kw = asNumber(biomassObj.rated_capacity_kw);
    activeComponents.push(kw !== null ? `Biomass ${numberFormatter.format(kw)} kW` : "Biomass Aktif");
  }
  const dieselObj = isRecord(componentsObj.diesel) ? componentsObj.diesel : null;
  if (dieselObj?.enabled) {
    const kw = asNumber(dieselObj.rated_capacity_kw);
    activeComponents.push(kw !== null ? `Diesel ${numberFormatter.format(kw)} kW` : "Diesel Aktif");
  }
  const dispatchParams = isRecord(simulationObj.dispatch_params) ? simulationObj.dispatch_params : null;
  if (dispatchParams?.allow_grid_import || dispatchParams?.allow_grid_export) {
    activeComponents.push("Jaringan Grid PLN");
  }

  return {
    locationLabel: locationParts.length > 0 ? locationParts.join(" | ") : "Belum diatur",
    peakLoadLabel: peakLoadKw !== null ? `${numberFormatter.format(peakLoadKw)} kW` : "Belum diatur",
    loadModeLabel: loadMode === "csv" ? "Profil CSV" : loadMode === "synthetic" ? "Profil Sintetis" : loadMode ?? "Tidak tersedia",
    topologyModeLabel:
      topologyMode === "sld_detail"
        ? "SLD Detail"
        : topologyMode === "simple"
          ? "Mode Ringkas"
          : topologyMode ?? "Mode Ringkas (bawaan)",
    dispatchLabel: dispatchStrategy ?? "Tidak tersedia",
    financialModeLabel: financialParts.length > 0 ? financialParts.join(" | ") : "Belum diatur",
    currencyCode,
    activeComponents,
  };
}

interface KpiItem {
  label: string;
  value: string;
  tone?: "pos" | "neg";
}

function extractKpiItems(summaryJson: Record<string, unknown>, currencyCode: string): KpiItem[] {
  const items: KpiItem[] = [];
  const summaryObj = isRecord(summaryJson.summary) ? summaryJson.summary : null;
  const financeObj = isRecord(summaryJson.finance_summary) ? summaryJson.finance_summary : null;
  const resolvedCurrency = asString(financeObj?.currency_code) ?? currencyCode;

  const npv = asNumber(financeObj?.npv) ?? asNumber(summaryJson.npv);
  if (npv !== null) {
    items.push({
      label: "NPV Proyek",
      value: formatCurrency(npv, resolvedCurrency),
      tone: npv >= 0 ? "pos" : "neg",
    });
  }

  const irr = asNumber(financeObj?.irr) ?? asNumber(summaryJson.irr);
  if (irr !== null) {
    items.push({
      label: "IRR",
      value: `${percentFormatter.format(irr * 100)}%`,
    });
  }

  const lcoe = asNumber(financeObj?.lcoe) ?? asNumber(summaryJson.lcoe);
  if (lcoe !== null) {
    items.push({
      label: "LCOE",
      value: `${formatCurrency(lcoe, resolvedCurrency)}/kWh`,
    });
  }

  const payback = asNumber(financeObj?.simple_payback_years) ?? asNumber(summaryJson.simple_payback_years);
  if (payback !== null) {
    items.push({
      label: "Payback Sederhana",
      value: `${numberFormatter.format(payback)} tahun`,
    });
  }

  const netCapex = asNumber(financeObj?.net_capex);
  if (netCapex !== null) {
    items.push({
      label: "CAPEX Bersih",
      value: formatCurrency(netCapex, resolvedCurrency),
    });
  }

  const renewableFraction = asNumber(summaryObj?.renewable_fraction);
  if (renewableFraction !== null) {
    items.push({
      label: "Fraksi Energi Terbarukan",
      value: `${percentFormatter.format(renewableFraction * 100)}%`,
    });
  }

  const pvGen = asNumber(summaryObj?.pv_generation_kwh);
  if (pvGen !== null) {
    items.push({
      label: "Produksi PV Tahun 1",
      value: `${integerFormatter.format(pvGen)} kWh`,
    });
  }

  const totalLoad = asNumber(summaryObj?.total_load_kwh);
  if (totalLoad !== null) {
    items.push({
      label: "Total Beban Tahun 1",
      value: `${integerFormatter.format(totalLoad)} kWh`,
    });
  }

  return items;
}

export default function AdminProjectInspectorClient({ projectId }: AdminProjectInspectorClientProps) {
  const { configured, authReady, user } = useAuth();
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [me, setMe] = useState<AdminMeResponse | null>(null);
  const [meLoading, setMeLoading] = useState(false);
  const [meError, setMeError] = useState<{ status: number; code: string; message: string } | null>(null);

  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<AdminProjectInspectSnapshot | null>(null);

  const loadAdminSession = useCallback(async () => {
    if (!configured || !authReady || !user) {
      setAccessToken(null);
      setMe(null);
      setMeError(null);
      return;
    }

    const rawClient = getSupabaseClient();
    if (!rawClient) {
      setMeError({
        status: 500,
        code: "supabase_unavailable",
        message: "Klien Supabase tidak tersedia di browser.",
      });
      return;
    }

    setMeLoading(true);
    setMeError(null);
    const { data: sessionData } = await rawClient.auth.getSession();
    const token = sessionData.session?.access_token ?? null;
    if (!token) {
      setAccessToken(null);
      setMe(null);
      setMeLoading(false);
      setMeError({
        status: 401,
        code: "missing_session_token",
        message: "Sesi login tidak ditemukan. Silakan masuk ulang.",
      });
      return;
    }

    const res = await fetchAdminJson<AdminMeResponse>("/api/admin/me", token);
    if (!res.ok) {
      setAccessToken(null);
      setMe(null);
      setMeError({ status: res.status, code: res.code, message: res.message });
      setMeLoading(false);
      return;
    }

    setAccessToken(token);
    setMe(res.data);
    setMeLoading(false);
  }, [authReady, configured, user]);

  useEffect(() => {
    void loadAdminSession();
  }, [loadAdminSession]);

  async function handleInspectSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || inspectLoading) return;

    const trimmedReason = reason.trim();
    if (trimmedReason.length < MIN_REASON_LENGTH) {
      setReasonError(`Alasan inspeksi wajib diisi minimal ${MIN_REASON_LENGTH} karakter.`);
      return;
    }

    setReasonError(null);
    setInspectError(null);
    setInspectLoading(true);

    const res = await fetchAdminJson<AdminProjectInspectSnapshot>(
      `/api/admin/projects/${encodeURIComponent(projectId)}/inspect`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({ reason: trimmedReason }),
      },
    );

    if (!res.ok) {
      setInspectError(res.message);
      setInspectLoading(false);
      return;
    }

    setSnapshot(res.data);
    setInspectLoading(false);
  }

  if (!configured) {
    return (
      <section className="card" style={{ maxWidth: "680px", margin: "1.5rem auto" }}>
        <div className="card-header">
          <h1>Inspektor Proyek Admin</h1>
        </div>
        <p className="note">
          Autentikasi cloud belum dikonfigurasi pada environment ini sehingga inspektor admin tidak tersedia.
        </p>
        <Link href="/" className="btn ghost btn-sm">
          Kembali ke Beranda
        </Link>
      </section>
    );
  }

  if (!authReady || meLoading) {
    return (
      <section className="card" style={{ maxWidth: "680px", margin: "1.5rem auto" }}>
        <div className="card-header">
          <h1>Inspektor Proyek Admin</h1>
        </div>
        <p className="note">Memeriksa sesi dan hak akses admin...</p>
      </section>
    );
  }

  if (!user) {
    const nextPath = `/admin/projects/${encodeURIComponent(projectId)}`;
    return (
      <section className="card" style={{ maxWidth: "680px", margin: "1.5rem auto" }}>
        <div className="card-header">
          <h1>Inspektor Proyek Admin</h1>
        </div>
        <p className="note" style={{ marginBottom: "1rem" }}>
          Silakan masuk dengan akun platform admin untuk membuka inspeksi proyek ini.
        </p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <Link href={`/login?next=${encodeURIComponent(nextPath)}`} className="btn primary btn-sm">
            Masuk ke Akun
          </Link>
          <Link href="/admin" className="btn ghost btn-sm">
            Kembali ke Dasbor Admin
          </Link>
        </div>
      </section>
    );
  }

  if (meError) {
    const isNotConfigured = meError.code === "admin_not_configured" || meError.status === 503;
    return (
      <section className="card" style={{ maxWidth: "680px", margin: "1.5rem auto" }}>
        <div className="card-header">
          <h1>{isNotConfigured ? "Server Admin Belum Dikonfigurasi" : "Gagal Memuat Akses Admin"}</h1>
        </div>
        <p className="note" style={{ marginBottom: "1rem" }}>
          {isNotConfigured
            ? "Konfigurasi admin server belum tersedia. Hubungi pengelola sistem untuk mengaktifkan akses admin platform."
            : meError.message}
        </p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="button" className="btn primary btn-sm" onClick={() => void loadAdminSession()}>
            <IconRefreshCw size={14} />
            <span>Coba Lagi</span>
          </button>
          <Link href="/admin" className="btn ghost btn-sm">
            Kembali ke Dasbor Admin
          </Link>
        </div>
      </section>
    );
  }

  if (!me || !canInspectAdminProjects(me.role) || !accessToken) {
    return (
      <section className="card" style={{ maxWidth: "680px", margin: "1.5rem auto" }}>
        <div className="card-header" style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <IconLock size={18} />
          <h1 style={{ margin: 0 }}>Akses Ditolak</h1>
        </div>
        <p className="note" style={{ marginBottom: "0.75rem" }}>
          {me?.role === "platform_support"
            ? `Peran Support Platform (${user.email ?? user.id}) tidak memiliki izin inspeksi proyek. Hanya Owner Platform dan Admin Platform yang diizinkan.`
            : `Akun ${user.email ?? user.id} tidak memiliki peran admin platform untuk menginspeksi proyek.`}
        </p>
        <Link href="/admin" className="btn ghost btn-sm">
          Kembali ke Dasbor Admin
        </Link>
      </section>
    );
  }

  if (!snapshot) {
    return (
      <div style={{ display: "grid", gap: "1rem", marginTop: "0.75rem", maxWidth: "720px", marginInline: "auto" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
          <Link href="/admin" className="btn ghost btn-sm">
            <IconChevronLeft size={14} />
            <span>Kembali ke Dasbor Admin</span>
          </Link>
          <span className="chip chip-viable">{getPlatformRoleLabel(me.role)}</span>
        </div>

        <section className="card" aria-labelledby="inspect-confirm-heading">
          <div className="card-header">
            <h1 id="inspect-confirm-heading" style={{ margin: 0, fontSize: "1.35rem" }}>
              Konfirmasi Inspeksi Proyek (Baca-Saja)
            </h1>
            <p className="note" style={{ margin: "0.35rem 0 0" }}>
              ID Proyek: <code className="tabular-nums">{projectId}</code>
            </p>
          </div>

          <div
            role="note"
            style={{
              background: "var(--warnbg)",
              color: "var(--warntext)",
              border: "1px solid var(--warntext)",
              borderRadius: "var(--radius-md)",
              padding: "0.75rem 1rem",
              marginBottom: "1rem",
              fontSize: "0.875rem",
              display: "flex",
              alignItems: "flex-start",
              gap: "0.6rem",
            }}
          >
            <span style={{ flexShrink: 0, display: "inline-flex", marginTop: "0.1rem" }} aria-hidden="true">
              <IconEye size={18} />
            </span>
            <div>
              Setiap inspeksi proyek oleh admin dicatat ke audit log platform. Masukkan alasan dukungan atau audit yang jelas sebelum membuka data proyek.
            </div>
          </div>

          <form onSubmit={(event) => void handleInspectSubmit(event)} noValidate>
            <div style={{ display: "grid", gap: "0.5rem", marginBottom: "1rem" }}>
              <label htmlFor="inspect-reason" style={{ fontWeight: 600, fontSize: "0.9375rem" }}>
                Alasan Inspeksi (minimal {MIN_REASON_LENGTH} karakter)
              </label>
              <textarea
                id="inspect-reason"
                name="reason"
                rows={3}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  if (reasonError) setReasonError(null);
                }}
                placeholder="Contoh: Investigasi tiket dukungan #412 terkait hasil simulasi BESS"
                aria-invalid={reasonError ? "true" : "false"}
                aria-describedby={reasonError ? "inspect-reason-error" : undefined}
                disabled={inspectLoading}
                style={{ width: "100%", resize: "vertical" }}
              />
              {reasonError && (
                <p id="inspect-reason-error" className="field-error" role="alert" style={{ margin: 0 }}>
                  {reasonError}
                </p>
              )}
            </div>

            {inspectError && (
              <div
                role="alert"
                style={{
                  padding: "0.75rem 1rem",
                  borderRadius: "var(--radius-md)",
                  background: "var(--errbg)",
                  color: "var(--errtext)",
                  border: "1px solid var(--errtext)",
                  marginBottom: "1rem",
                  fontSize: "0.875rem",
                }}
              >
                {inspectError}
              </div>
            )}

            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button type="submit" className="btn primary" disabled={inspectLoading}>
                {inspectLoading ? "Membuka Inspeksi..." : "Buka Inspeksi Baca-Saja"}
              </button>
              <Link href="/admin" className="btn ghost">
                Batal
              </Link>
            </div>
          </form>
        </section>
      </div>
    );
  }

  const { project, latestRun, activityLogs } = snapshot;
  const configSummary = extractConfigSummary(project.configJson);
  const canRenderSchematic = isRenderableHybridConfig(project.configJson);
  const schematicConfig: HybridProjectConfig | null = canRenderSchematic
    ? (project.configJson as unknown as HybridProjectConfig)
    : null;
  const schematicResult = latestRun ? asSchematicResult(latestRun.summaryJson) : null;
  const kpiItems = latestRun ? extractKpiItems(latestRun.summaryJson, configSummary.currencyCode) : [];

  return (
    <div style={{ display: "grid", gap: "1rem", marginTop: "0.75rem" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
        <Link href="/admin" className="btn ghost btn-sm">
          <IconChevronLeft size={14} />
          <span>Kembali ke Dasbor Admin</span>
        </Link>
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
          <span className="chip chip-viable">{getPlatformRoleLabel(me.role)}</span>
          <span className="chip">Baca-Saja</span>
        </div>
      </div>

      <div
        role="status"
        style={{
          background: "var(--warnbg)",
          color: "var(--warntext)",
          border: "1px solid var(--warntext)",
          borderRadius: "var(--radius-md)",
          padding: "0.85rem 1rem",
          fontWeight: 600,
          display: "flex",
          alignItems: "center",
          gap: "0.65rem",
        }}
      >
        <span style={{ flexShrink: 0, display: "inline-flex" }} aria-hidden="true">
          <IconEye size={18} />
        </span>
        <span>Mode Inspeksi Admin (Baca-Saja). Perubahan tidak dapat disimpan.</span>
      </div>

      <header className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem", flexWrap: "wrap" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "1.35rem" }}>{project.projectName}</h1>
            <p className="note" style={{ margin: "0.25rem 0 0" }}>
              ID Proyek: <code className="tabular-nums">{project.id}</code>
            </p>
          </div>
          <span className="chip">{project.status}</span>
        </div>

        <dl
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: "0.75rem 1rem",
            margin: "1rem 0 0",
          }}
        >
          <div>
            <dt className="note" style={{ fontSize: "0.75rem" }}>Pemilik</dt>
            <dd style={{ margin: "0.15rem 0 0", fontWeight: 600, wordBreak: "break-word" }}>
              {project.ownerEmail ?? project.ownerId}
            </dd>
          </div>
          <div>
            <dt className="note" style={{ fontSize: "0.75rem" }}>Organisasi</dt>
            <dd style={{ margin: "0.15rem 0 0", fontWeight: 600 }}>
              {project.organizationName ?? "Pribadi (tanpa organisasi)"}
            </dd>
          </div>
          <div>
            <dt className="note" style={{ fontSize: "0.75rem" }}>Revisi &amp; Versi Skema</dt>
            <dd className="tabular-nums" style={{ margin: "0.15rem 0 0", fontWeight: 600 }}>
              Rev {project.revision} (v{project.schemaVersion})
            </dd>
          </div>
          <div>
            <dt className="note" style={{ fontSize: "0.75rem" }}>Diperbarui</dt>
            <dd className="tabular-nums" style={{ margin: "0.15rem 0 0", fontWeight: 600 }}>
              {formatAdminDateTime(project.updatedAt)}
            </dd>
          </div>
        </dl>
      </header>

      <section className="card" aria-labelledby="config-summary-heading">
        <div className="card-header">
          <h2 id="config-summary-heading">Ringkasan Konfigurasi Sistem</h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            Ringkasan parameter utama dari konfigurasi proyek tersimpan.
          </p>
        </div>

        <dl
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: "0.75rem 1rem",
            margin: 0,
          }}
        >
          <div>
            <dt className="note" style={{ fontSize: "0.75rem" }}>Lokasi</dt>
            <dd className="tabular-nums" style={{ margin: "0.15rem 0 0", fontWeight: 600 }}>
              {configSummary.locationLabel}
            </dd>
          </div>
          <div>
            <dt className="note" style={{ fontSize: "0.75rem" }}>Beban Puncak &amp; Profil</dt>
            <dd className="tabular-nums" style={{ margin: "0.15rem 0 0", fontWeight: 600 }}>
              {configSummary.peakLoadLabel} ({configSummary.loadModeLabel})
            </dd>
          </div>
          <div>
            <dt className="note" style={{ fontSize: "0.75rem" }}>Mode Topologi &amp; Dispatch</dt>
            <dd style={{ margin: "0.15rem 0 0", fontWeight: 600 }}>
              {configSummary.topologyModeLabel} | {configSummary.dispatchLabel}
            </dd>
          </div>
          <div>
            <dt className="note" style={{ fontSize: "0.75rem" }}>Mode Finansial</dt>
            <dd style={{ margin: "0.15rem 0 0", fontWeight: 600 }}>
              {configSummary.financialModeLabel} ({configSummary.currencyCode})
            </dd>
          </div>
        </dl>

        <div style={{ marginTop: "1rem" }}>
          <div className="note" style={{ fontSize: "0.75rem", marginBottom: "0.4rem" }}>
            Komponen Aktif
          </div>
          {configSummary.activeComponents.length === 0 ? (
            <p className="note" style={{ margin: 0 }}>Belum ada komponen pembangkit atau penyimpanan aktif.</p>
          ) : (
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
              {configSummary.activeComponents.map((label) => (
                <span key={label} className="chip tabular-nums">
                  {label}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="card" aria-labelledby="schematic-heading">
        <div className="card-header">
          <h2 id="schematic-heading">Pratinjau Skema Sistem</h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            Tampilan topologi baca-saja berdasarkan konfigurasi proyek.
          </p>
        </div>
        {schematicConfig ? (
          <div style={{ overflowX: "auto", width: "100%" }}>
            <SchematicErrorBoundary>
              <SystemSchematicSvg config={schematicConfig} result={schematicResult} state="ready" />
            </SchematicErrorBoundary>
          </div>
        ) : (
          <div className="state" role="status">
            <p className="note" style={{ margin: 0 }}>
              Konfigurasi proyek menggunakan format minimal atau versi lama sehingga pratinjau skema SVG tidak tersedia.
            </p>
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="kpi-summary-heading">
        <div className="card-header">
          <h2 id="kpi-summary-heading">Ringkasan Simulasi Terbaru</h2>
          {latestRun ? (
            <p className="note tabular-nums" style={{ margin: "0.2rem 0 0" }}>
              Run {latestRun.id} | Engine {latestRun.engineVersion} | Kontrak {latestRun.contractVersion} | {formatAdminDateTime(latestRun.createdAt)}
            </p>
          ) : (
            <p className="note" style={{ margin: "0.2rem 0 0" }}>
              Proyek ini belum memiliki riwayat simulasi tersimpan.
            </p>
          )}
        </div>

        {latestRun && kpiItems.length > 0 && (
          <div className="kpi-grid">
            {kpiItems.map((item) => (
              <div key={item.label} className="kpi">
                <span>{item.label}</span>
                <b className={`tabular-nums${item.tone ? ` ${item.tone}` : ""}`}>{item.value}</b>
              </div>
            ))}
          </div>
        )}

        {latestRun && kpiItems.length === 0 && (
          <p className="note" style={{ margin: 0 }}>
            Data ringkasan KPI belum tersedia pada hasil simulasi terbaru.
          </p>
        )}
      </section>

      <section className="card" aria-labelledby="activity-logs-heading">
        <div className="card-header">
          <h2 id="activity-logs-heading">Log Aktivitas Proyek</h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            Riwayat aktivitas terbaru pada proyek ini (hanya baca).
          </p>
        </div>

        <div style={{ overflowX: "auto", width: "100%" }}>
          <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left" }}>
                <th style={{ padding: "0.6rem 0.75rem" }}>Waktu</th>
                <th style={{ padding: "0.6rem 0.75rem" }}>Aktor</th>
                <th style={{ padding: "0.6rem 0.75rem" }}>Aksi</th>
                <th style={{ padding: "0.6rem 0.75rem" }}>Ringkasan</th>
              </tr>
            </thead>
            <tbody>
              {activityLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                    Belum ada catatan aktivitas untuk proyek ini.
                  </td>
                </tr>
              ) : (
                activityLogs.map((log) => (
                  <tr key={log.id} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td className="tabular-nums" style={{ padding: "0.65rem 0.75rem", whiteSpace: "nowrap" }}>
                      {formatAdminDateTime(log.createdAt)}
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem", wordBreak: "break-word" }}>
                      {log.actorEmail}
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      <span className="chip">{log.action}</span>
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem", wordBreak: "break-word" }}>
                      {log.summary}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
