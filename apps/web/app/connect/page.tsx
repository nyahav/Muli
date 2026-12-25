import type { Metadata } from "next";
import { mcpUrl } from "../../lib/agents.ts";
import { Connect } from "./connect.tsx";

export const metadata: Metadata = { title: "חיבור סוכן אישי למלי", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default function Page() {
  return <Connect address={mcpUrl()} />;
}
