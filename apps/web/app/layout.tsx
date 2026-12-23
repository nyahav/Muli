export const metadata = { title: "מולי", description: "העגלה שחושבת בשבילך" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="he" dir="rtl"><body>{children}</body></html>;
}
