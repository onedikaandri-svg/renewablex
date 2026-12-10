import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import AppFooter, { SkipToMainLink } from "@/components/AppFooter";
import AppHeader from "@/components/AppHeader";
import { ToastProvider } from "@/components/Toast";
import { AuthProvider } from "@/lib/auth-context";
import { PreferencesProvider } from "@/lib/preferences";

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "RenewableX: Hybrid Energy System Design & PV Screening",
  description: "Hybrid energy system simulation (PV, BESS, Biomass, Diesel, EMS) and preliminary PV feasibility screening.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${ibmPlexSans.variable} ${ibmPlexMono.variable}`}>
      <body>
        <PreferencesProvider>
          <ToastProvider>
            <AuthProvider>
              <SkipToMainLink />
              <AppHeader />
              <main id="main-content" className="wrap" tabIndex={-1}>
                {children}
              </main>
              <AppFooter />
            </AuthProvider>
          </ToastProvider>
        </PreferencesProvider>
      </body>
    </html>
  );
}
