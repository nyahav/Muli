import type { Metadata } from "next";
import { Week } from "./week.tsx";

export const metadata: Metadata = { title: "השבוע שלכם אצל מלי", robots: { index: false, follow: false } };

export default function Page() {
  return <Week />;
}
