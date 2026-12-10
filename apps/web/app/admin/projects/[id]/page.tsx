import type { Metadata } from "next";
import AdminProjectInspectorClient from "@/components/admin/AdminProjectInspectorClient";

export const metadata: Metadata = {
  title: "Inspektor Proyek Admin | RenewableX",
  description: "Tampilan inspeksi proyek baca-saja untuk admin platform.",
};

export default async function AdminProjectInspectorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AdminProjectInspectorClient projectId={id} />;
}
