"use client";

import type { ReactNode } from "react";

export interface UnifiedKpiItem {
  label: string;
  value: string;
  sub?: ReactNode;
  badge?: {
    label: string;
    tone: "viable" | "marginal" | "unviable" | "neutral";
  };
}

export default function UnifiedKpiCard({
  items,
  ariaLabel,
}: {
  items: ReadonlyArray<UnifiedKpiItem>;
  ariaLabel: string;
}) {
  return (
    <section className="wm-v2-kpi-card" aria-label={ariaLabel}>
      {items.map((item, idx) => (
        <div key={idx} className="wm-v2-kpi-cell">
          <span className="wm-v2-kpi-label">{item.label}</span>
          <span className="wm-v2-kpi-value">{item.value}</span>
          {item.badge ? (
            <span className={`wm-status-pill wm-pill-${item.badge.tone}`}>
              {item.badge.label}
            </span>
          ) : item.sub ? (
            <span className="wm-v2-kpi-sub">{item.sub}</span>
          ) : null}
        </div>
      ))}
    </section>
  );
}
