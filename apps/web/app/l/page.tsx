import type { Metadata } from "next";
import { List } from "./list.tsx";

// WhatsApp shows this in link previews, so it never mentions what is on the list.
export const metadata: Metadata = { title: "הרשימה שלכם אצל מולי", robots: { index: false, follow: false } };

export default function Page() {
  return <List />;
}
