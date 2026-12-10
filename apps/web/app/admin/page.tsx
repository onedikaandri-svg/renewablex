import type { Metadata } from "next";
import AdminDashboardClient from "@/components/admin/AdminDashboardClient";

export const metadata: Metadata = {
  title: "Dasbor Admin | RenewableX",
  description: "Dasbor admin platform internal untuk memantau pengguna, organisasi, peran, dan audit log.",
};

export default function AdminPage() {
  return <AdminDashboardClient />;
}
