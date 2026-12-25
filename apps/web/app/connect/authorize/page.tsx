import type { Metadata } from "next";
import { Authorize } from "./authorize.tsx";

export const metadata: Metadata = { title: "אישור לסוכן אישי", robots: { index: false, follow: false } };

export default function Page() {
  return <Authorize />;
}
