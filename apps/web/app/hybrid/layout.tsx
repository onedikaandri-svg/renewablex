import type { ReactNode } from "react";
import HybridAuthGate from "@/components/hybrid/HybridAuthGate";

export default function HybridLayout({ children }: { children: ReactNode }) {
  return <HybridAuthGate>{children}</HybridAuthGate>;
}
