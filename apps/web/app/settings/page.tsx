import type { Metadata } from "next";
import { Settings } from "./settings.tsx";

export const metadata: Metadata = { title: "ההגדרות שלי אצל מלי", robots: { index: false, follow: false } };

export default function Page() {
  return <Settings />;
}
