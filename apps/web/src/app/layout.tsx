import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { LegacyTokenCleanup } from "@/components/auth/legacy-token-cleanup";
import { getSessionTariff } from "@/lib/api/session-data";
import { DemoNotice } from "@/components/demo/DemoNotice";
import { isDemoMode } from "@/lib/demo/demo-mode";
import { AppShell } from "@/components/layout/app-shell";
import { GeolocationBridge } from "@/components/layout/GeolocationBridge";
import { Toaster } from "@/components/ui/toaster";
import { ConversionFlowProvider } from "@/hooks/use-conversion-flow";
import { CurrencyProvider } from "@/hooks/use-currency";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin"],
});

const jetBrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Solar Intelligence Platform",
  description: "Make more of the solar system you own. Understand performance, compare upgrades, and plan your next investment with transparent assumptions.",
};

/**
 * Resolve the currency the signed-in user should see money in: the active
 * site's Tariff currency. Shares the request-scoped tariff fetch with pages
 * via `getSessionTariff` so layout + dashboard don't double-hit the API.
 */
async function resolveSessionCurrency(): Promise<string | undefined> {
  try {
    const tariff = await getSessionTariff();
    return tariff?.currency ?? undefined;
  } catch {
    return undefined;
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const demo = isDemoMode();
  const sessionCurrency = await resolveSessionCurrency();
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${plusJakarta.variable} ${jetBrainsMono.variable} antialiased`} suppressHydrationWarning>
        <Toaster>
          <LegacyTokenCleanup />
          {/* Captures the visitor's real location (with permission) so demo
              dashboards use live local weather/solar data. */}
          {demo ? null : <GeolocationBridge />}
          {/* CurrencyProvider is the single source of truth for "what
              currency should this user see money in?" — resolved from the
              active site's tariff, falling back to ILS (launch market) for
              anonymous visitors or when no tariff exists yet. */}
          <CurrencyProvider currency={sessionCurrency ?? "ILS"}>
            {/* ConversionFlowProvider mounts a single modal instance for
                every CTA in the product (doc 15). It must sit inside
                the toaster/auth boundary so the modal can render
                success chips and reach accessToken-backed APIs. */}
            <ConversionFlowProvider demo={demo}>
              <AppShell demo={demo}>
                {demo ? <DemoNotice /> : null}
                {children}
              </AppShell>
            </ConversionFlowProvider>
          </CurrencyProvider>
        </Toaster>
      </body>
    </html>
  );
}
