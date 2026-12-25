import type { Metadata, Viewport } from "next";
import { Assistant, Karantina } from "next/font/google";
import { SITE } from "../site.ts";
import { SAVED_LOOK } from "./look.tsx";
import "./globals.css";

const text = Assistant({ subsets: ["hebrew", "latin"], variable: "--font-text" });
const display = Karantina({ subsets: ["hebrew", "latin"], weight: "700", variable: "--font-display" });

const title = "מלי, רשימת הקניות שחיה בוואטסאפ";
const { description } = SITE;
const picture = { url: `${SITE.url}share.png`, width: 1200, height: 630, alt: "מלי, העגלה שחושבת בשבילך" };
export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: title, template: "%s | מלי" },
  description,
  openGraph: { type: "website", locale: "he_IL", siteName: "מלי", url: SITE.url, title, description, images: [picture] },
  twitter: { card: "summary_large_image", title, description, images: [picture.url] },
};
export const viewport: Viewport = { themeColor: "#0a5cff" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="he" dir="rtl" data-scroll-behavior="smooth" className={`${text.variable} ${display.variable}`} suppressHydrationWarning><head>
    <meta name="darkreader-lock" />{/* The site has its own dark look. The Dark Reader extension made the products unreadable. */}
    <script dangerouslySetInnerHTML={{ __html: SAVED_LOOK }} />
  </head><body>{children}</body></html>;
}
