import type { Metadata } from "next";
import { History } from "./history.tsx";

export const metadata: Metadata = { title: "הקניות שלי אצל מלי", robots: { index: false, follow: false } };

export default function Page() {
  return <History />;
}
