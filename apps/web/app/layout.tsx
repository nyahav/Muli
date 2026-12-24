import type { Metadata, Viewport } from "next";
import { Assistant, Karantina } from "next/font/google";
import { EARLY } from "./theme.ts";
import "./globals.css";

const text = Assistant({ subsets: ["hebrew", "latin"], variable: "--font-text" });
const display = Karantina({ subsets: ["hebrew", "latin"], weight: "700", variable: "--font-display" });

export const metadata: Metadata = { title: "מלי", description: "העגלה שחושבת בשבילך" };
export const viewport: Viewport = { themeColor: "#0a5cff", viewportFit: "cover" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="he" dir="rtl" className={`${text.variable} ${display.variable}`} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: EARLY }} /></head><body>{children}</body></html>;
}
