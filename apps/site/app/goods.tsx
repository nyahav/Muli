// What stands on the shelf. Drawn like the logo: one ink line and the brand blue.
export interface Good { name: string; department: string; icon: string; price: number; about?: boolean; art: React.ReactNode }
const B = "#0a5cff";
const word = (text: string, y: number, size = 21, fill = "#111") => <text x="40" y={y} textAnchor="middle" fontSize={size} fill={fill} stroke="none" className="print">{text}</text>;

export const GOODS: Good[] = [
  { name: "חלב", department: "חלב וביצים", icon: "🥛", price: 6.92, art: <><path d="M20 94V36l9-19h24l9 19v58z" /><path d="M29 17V9h24v8M20 36h42" /><path d="M20 66c7-8 14-8 21 0s14 8 21 0v28H20z" fill={B} />{word("חלב", 58)}</> },
  { name: "ביצים", department: "חלב וביצים", icon: "🥛", price: 14.54, art: <><ellipse cx="20" cy="64" rx="10" ry="14" /><ellipse cx="40" cy="64" rx="10" ry="14" /><ellipse cx="60" cy="64" rx="10" ry="14" /><path d="M5 68q5 8 10 0 5 8 10 0 5 8 10 0 5 8 10 0 5 8 10 0 5 8 10 0 5 8 10 0l-5 26H10z" fill={B} /></> },
  { name: "עגבניות", department: "ירקות ופירות", icon: "🥕", price: 8.9, about: true, art: <><circle cx="24" cy="75" r="19" /><circle cx="56" cy="75" r="19" /><circle cx="40" cy="47" r="19" /><path d="M40 34l3-9M31 33l9 3 9-3-6 6 3 6-6-4-6 4 3-6zM15 61l9 3 9-3-6 6 3 6-6-4-6 4 3-6zM47 61l9 3 9-3-6 6 3 6-6-4-6 4 3-6z" fill={B} /></> },
  { name: "לחם", department: "לחם ומאפים", icon: "🍞", price: 8.4, art: <><path d="M10 94V64C-1 56 4 38 20 38h40c16 0 21 18 10 26v30z" /><path d="M22 46l-4 8M36 46l-4 8M50 46l-4 8M64 46l-4 8" /><path d="M10 68h60v18H10z" fill={B} />{word("לחם", 84, 19, "#fff")}</> },
  { name: "במבה", department: "חטיפים ומתוקים", icon: "🍫", price: 3.9, art: <><path d="M14 22l5-5 5 5 5-5 5 5 6-5 5 5 5-5 5 5 5-5 5 5 3 70-5 3-5-3-5 3-6-3-5 3-5-3-6 3-5-3-6 3-6-3z" /><circle cx="40" cy="52" r="19" fill={B} />{word("במבה", 59, 20, "#fff")}<path d="M24 80q6-6 10 0M44 80q6-6 10 0" /></> },
  { name: "קוטג'", department: "חלב וביצים", icon: "🥛", price: 5.9, art: <><path d="M12 56h56l-7 38H19z" /><path d="M8 46h64v10H8z" fill={B} />{word("קוטג'", 82)}</> },
  { name: "מלפפונים", department: "ירקות ופירות", icon: "🥕", price: 9.9, about: true, art: <><rect x="4" y="74" width="72" height="20" rx="10" /><rect x="10" y="54" width="62" height="20" rx="10" fill={B} /><rect x="16" y="34" width="50" height="20" rx="10" /><path d="M16 84h8M34 80h8M52 86h8M26 42h7M44 46h7" /></> },
  { name: "אורז", department: "מזווה", icon: "🥫", price: 8.9, art: <><path d="M17 94l-3-62 4-6h44l4 6-3 62z" /><path d="M14 32h52" /><path d="M16 66h48l-1 28H17z" fill={B} />{word("אורז", 56, 23)}<path d="M26 78l5 3M40 74l4 4M52 80l-5 4M34 87l6-2" stroke="#fff" /></> },
  { name: "קפה שחור", department: "שתייה", icon: "🥤", price: 18.9, art: <><path d="M18 94V40q0-6 6-6h32q6 0 6 6v54z" /><path d="M16 20h48v14H16z" fill={B} /><path d="M18 52h44v26H18z" />{word("קפה", 72, 22)}</> },
  { name: "נייר טואלט", department: "ניקיון ובית", icon: "🧽", price: 29.9, art: <><path d="M10 62h28v32H10zM42 62h28v32H42zM26 28h28v34H26z" /><ellipse cx="24" cy="62" rx="14" ry="5" /><ellipse cx="56" cy="62" rx="14" ry="5" /><ellipse cx="40" cy="28" rx="14" ry="5" /><path d="M20 62h8M52 62h8M36 28h8" stroke={B} strokeWidth="4" /></> },
];
export const Art = ({ good }: { good: Good }) => <svg viewBox="0 0 80 96" className="art" aria-hidden="true">{good.art}</svg>;
