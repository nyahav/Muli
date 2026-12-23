import type { Metadata } from "next";
import { Deals } from "./deals.tsx";

export const metadata: Metadata = { title: "מבצעי היום אצל מלי", robots: { index: false, follow: false } };

export default function Page() {
  return <Deals />;
}
