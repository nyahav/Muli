import type { Metadata } from "next";
import { Recipes } from "./recipes.tsx";

export const metadata: Metadata = { title: "המתכונים שלכם אצל מלי", robots: { index: false, follow: false } };

export default function Page() {
  return <Recipes />;
}
