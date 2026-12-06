"use client";

import { useEffect } from "react";
import { IconUpload } from "@/components/Icons";
import { useAuth } from "@/lib/auth-context";
import { tr, usePreferences } from "@/lib/preferences";

export default function CloudWorkspaceBar({
  onSynced,
}: {
  onSynced: () => void;
}) {
  const { lang } = usePreferences();
  const {
    configured,
    authReady,
    user,
    pendingLocalCount,
    migrating,
    lastSyncedAt,
    migrateLocalProjects,
  } = useAuth();

  useEffect(() => {
    if (lastSyncedAt) {
      onSynced();
    }
  }, [lastSyncedAt, onSynced]);

  if (!configured || !authReady || !user || pendingLocalCount <= 0) {
    return null;
  }

  async function handleMigrate() {
    await migrateLocalProjects();
    onSynced();
  }

  return (
    <section
      className="state"
      style={{
        marginTop: "1.25rem",
        marginBottom: "1.25rem",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "0.75rem",
      }}
      aria-label={tr(lang, "Local project migration", "Migrasi proyek lokal", "ローカルプロジェクト移行")}
    >
      <div>
        <strong style={{ display: "block", fontSize: "0.95rem" }} className="tabular-nums">
          {tr(
            lang,
            `${pendingLocalCount} local browser project(s) ready to import`,
            `${pendingLocalCount} proyek lokal di browser siap diimpor`,
            `${pendingLocalCount} 件のローカル案件をクラウドへ移行できます`,
          )}
        </strong>
        <p style={{ margin: "0.2rem 0 0", fontSize: "0.875rem" }}>
          {tr(
            lang,
            "Back up existing browser projects into your cloud account without deleting local copies.",
            "Cadangkan proyek lokal ke akun cloud Anda tanpa menghapus salinan di browser.",
            "ローカルのコピーを残したまま、既存案件をクラウドアカウントへ保存します。",
          )}
        </p>
      </div>
      <button
        type="button"
        className="btn primary"
        disabled={migrating}
        onClick={() => void handleMigrate()}
      >
        <IconUpload size={15} />
        {migrating
          ? tr(lang, "Importing...", "Mengimpor...", "移行中...")
          : tr(lang, "Import Local Projects to Cloud", "Impor Proyek Lokal ke Akun Cloud", "ローカル案件をクラウドへ移行")}
      </button>
    </section>
  );
}
