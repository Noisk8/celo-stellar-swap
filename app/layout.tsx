import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "COPm → USDC (Stellar) → Pesos por Bre-B",
  description:
    "Demo móvil del flujo COPm en Celo → USDT (Uniswap v4) → USDC nativo en Stellar (Layerswap) → pesos por Bre-B (VANK). En modo demo es una simulación sin fondos reales.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b3d2e",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className="h-full">
      <body className="min-h-full bg-slate-50 text-slate-900 antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
