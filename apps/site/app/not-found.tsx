import Link from "next/link";
import { Bottom, Top } from "./parts.tsx";

export default function NotFound() {
  return <><Top /><main className="paper"><h1>המדף הזה ריק</h1><p className="lead">אין כאן דף כזה. <Link href="/">חזרה לכניסה</Link></p></main><Bottom /></>;
}
