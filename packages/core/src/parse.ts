import { OTHER, findDepartment, findExact, normalize } from "./catalog.ts";

// The "rules" reader from the spec: no AI, and later the fallback when AI is down.

export type Unit = "unit" | "kg" | "g" | "l" | "ml" | "pack" | "bottle" | "can" | "piece"; // piece: a count from a recipe, where "unit" may mean a package
export interface ParsedItem {
  key: string;
  raw: string;
  name: string;
  department: string;
  quantity: number;
  /** False when the person gave no number, so we don't overwrite an earlier one. */
  explicit: boolean;
  unit: Unit;
  optional: boolean;
}
export type Parsed =
  | { intent: "add"; items: ParsedItem[] }
  | { intent: "remove"; items: ParsedItem[] }
  | { intent: "price"; query: string }
  | { intent: "deals"; query?: string }
  | { intent: "show" | "total" | "new" | "help" | "hello" | "thanks" | "delete_me" | "confirm_delete" | "settings" | "agent" };

const UNITS: [Unit, string][] = [
  ["kg", "קילו קג קילוגרם קילוגרמים"],
  ["g", "גרם גר"],
  ["l", "ליטר ליטרים"],
  ["ml", "מל מיליליטר"],
  ["pack", "חבילה חבילות חבילת מארז מארזים שקית שקיות קרטון קרטונים תבנית"],
  ["bottle", "בקבוק בקבוקים בקבוקי"],
  ["can", "פחית פחיות קופסה קופסא קופסאות קופסת"],
];
export const unitOf = new Map(UNITS.flatMap(([u, words]) => words.split(" ").map((w) => [w, u] as const)));
export const NUMBERS: Record<string, number> = {
  חצי: 0.5, רבע: 0.25, אחד: 1, אחת: 1, שני: 2, שתי: 2, שניים: 2, שתיים: 2, שלוש: 3, שלושה: 3,
  ארבע: 4, ארבעה: 4, חמש: 5, חמישה: 5, שש: 6, שישה: 6, שבע: 7, שבעה: 7, שמונה: 8, תשע: 9, תשעה: 9, עשר: 10, עשרה: 10,
};

const COMMANDS: [RegExp, Exclude<Parsed["intent"], "add" | "remove" | "price" | "deals">][] = [
  [/^(תפריט|עזרה|help|menu)$/, "help"],
  [/^(ה?רשימה( שלי)?|מה ברשימה|תראה לי את הרשימה|תראה רשימה)$/, "show"],
  [/^כמה (זה )?(יוצא|יצא|ייצא|יעלה|עולה|עולים|הסל|הרשימה)( לי| לנו)?( (הסל|הרשימה|הכל|הכול|הקניות|הקנייה|יוצא|יוצאת|עולה))?( שלי)?$/, "total"],
  [/^(רשימה חדשה|סל חדש|סיימתי|נקה רשימה)$/, "new"],
  [/^(תודה( רבה)?|תודה (מלי|מולי)|מעולה|אחלה|סבבה|ok|אוקיי|אוקי|יופי)$/, "thanks"],
  [/^(ה?הגדרות( שלי)?|settings|(להחליף|לשנות|לבחור|תחליפו?|תשנו?|החלפת|בחירת) (את )?ה?(חנות|סניף|סופר|רשת|ערכת נושא)|(איזה|איזו|באיזה|באיזו) (סופר|סניף|חנות|רשת)( אני| אנחנו)?|(מצב|מראה) (כהה|בהיר))$/, "settings"],
  [/^(?:(?:לחבר|תחברו?|חיבור|להתחבר|התחברות)(?: את)? [לה]?-?(?:סוכן(?: אישי)?|muse|מיוז|claude|קלוד|chatgpt)|(?:קוד ל)?סוכן אישי)$/, "agent"],
  [/^(?:לנתק|תנתקו?|ניתוק)(?: את)? ה?סוכן(?: אישי)?$/, "settings"],
  [/^מחק אותי$/, "delete_me"],
  [/^כן,? למחוק$/, "confirm_delete"],
];

const GREETING = "הי+|שלום(?: לך| לכם)?|אהלן|הלו|בוקר טוב|בוקר אור|ערב טוב|לילה טוב|צהריים טובים|שבוע טוב|שבת שלום|מה נשמע|מה קורה|מה המצב|מה העניינים|מה שלומך|מה שלומכם|(?:תגידו ל)?(?:מלי|מולי)|hi+|hello|hey|start";
const PAUSE = "[\\s,.!?…~\\-\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\u200d\\ufe0f]";
const GREETINGS = new RegExp(`^${PAUSE}*(?:(?:${GREETING})(?:${PAUSE}+|$))+`, "iu");

/** "היי מלי, חלב וביצים" becomes "חלב וביצים". Empty when the whole message is a greeting. */
export const withoutGreeting = (text: string): string => text.replace(GREETINGS, "");

export function parseMessage(message: string): Parsed {
  const text = withoutGreeting(message);
  if (!text && message) return { intent: "hello" };
  const t = normalize(text);
  for (const [pattern, intent] of COMMANDS) if (pattern.test(t)) return { intent };
  const deals = t.match(/^(?:ה?מבצעים|מבצעי היום|מבצע|מה בהנחה|מה (?:יש )?במבצע|מה ה?מבצעים|(?:אפשר|תראה לי|יש) (?:את )?ה?מבצעים|(?:איזה|אילו) מבצעים(?: יש)?|ה?הנחות|הנחה)(?: של)?(?: היום)?(?: (?:על |של |ב(?=\S{3}))?(.+))?$/);
  if (deals) return { intent: "deals", ...(deals[1] && { query: deals[1] }) };
  const price = t.match(/^(?:מחיר(?: של)?|כמה עולה|כמה עולים|כמה עולות|כמה זה)\s+(?:ה(?=\S{3}))?(.+)$/);
  if (price) return { intent: "price", query: price[1]! };
  const available = t.match(/^(?:איזה|אילו|איזו)\s+(.+?)\s+יש(?:\s+(?:לכם|להם|בסופר))?$/) ?? t.match(/^יש (?:לכם|להם|בסופר)\s+(.+)$/);
  if (available) return { intent: "price", query: available[1]! };
  const remove = text.trim().match(/^(?:תורידו?|להוריד|הורד|תמחקו?|למחוק|מחק|בלי)\s+(?:את\s+)?([\s\S]+)$/);
  if (remove) {
    // "את החלב" means the item "חלב"
    const items = parseItems(remove[1]!).map((i) => (findExact(i.name) ? i : withoutThe(i)));
    return { intent: "remove", items };
  }
  const items = parseNew(text);
  const parts = text.split(/[\n,]/).filter((p) => p.trim());
  // "כלום, מה המבצעים?" has nothing to buy, but it does ask for something.
  if (!items.length && parts.length > 1) for (const part of parts) { const p = parseMessage(part); if (p.intent !== "add" && p.intent !== "hello") return p; }
  return { intent: "add", items };
}

function withoutThe(item: ParsedItem): ParsedItem {
  const bare = item.name.replace(/^ה/, "");
  return findExact(bare) || findDepartment(bare) ? toItem(bare, item.raw) : item;
}

const NOT_GROCERIES = /^(?:כן|לא|כלום|שום דבר|לא יודעת?|(?:מה|איזה|איזו|אילו|איך|למה|מתי|איפה|האם|אפשר|תגיד|תגידי) .+)$/;

/** Items to add. Questions and small talk stay off the list. */
export const parseNew = (text: string): ParsedItem[] => parseItems(text).filter((i) => !NOT_GROCERIES.test(normalize(i.raw)));

export function parseItems(text: string): ParsedItem[] {
  return text
    .split(/\n|;|,(?!\d)|(?<!\d),/)
    .flatMap(splitTogether)
    .map((chunk) => toItem(chunk, chunk.trim()))
    .filter((i) => i.name.length > 1);
}

/** Splits "חלב, ביצים ועגבניות" and "חלב ביצים לחם", but not "וופלים" or "רסק עגבניות". */
function splitTogether(chunk: string): string[] {
  const words = chunk.trim().split(/\s+/);
  for (let i = 1; i < words.length; i++) {
    const rest = [words[i]!.slice(1).replace(/^[-־–]/, ""), ...words.slice(i + 1)].join(" ");
    if (words[i]!.startsWith("ו") && !/^ו(חצי|רבע)$/.test(words[i]!) && !findDepartment(words[i]!) && isItem(rest)) {
      return [words.slice(0, i).join(" "), ...splitTogether(rest)];
    }
  }
  if (words.length >= 3 && !findExact(chunk) && words.every((w) => findExact(w))) return words;
  return [chunk];
}

const isItem = (text: string) => findDepartment(takeQuantity(normalize(text)).name) !== undefined;

function toItem(chunk: string, raw: string): ParsedItem {
  let t = normalize(chunk)
    .replace(/^(?:[-•·+]+|\d+[.)](?=\s))\s*/, "")
    .replace(/^(?:אני |אנחנו )?(?:צריך|צריכה|צריכים|חסר לי|חסר|חסרים|תוסיף|תוסיפי|תוסיפו|להוסיף|לקנות|תקנה|תקני|תקנו|גם|עוד)\s+/, "");
  const optional = /(^|\s)ו?אם יש(\s|$)/.test(t);
  if (optional) t = t.replace(/(^|\s)ו?אם יש(\s|$)/, " ").replace(/^\s*(?:אז\s+)?/, "").trim();
  const { name, quantity, unit } = takeQuantity(t);
  const known = findExact(name);
  return {
    key: known?.name ?? name,
    raw,
    name: known?.name ?? name,
    department: known?.department ?? findDepartment(name) ?? OTHER,
    quantity: quantity ?? 1,
    explicit: quantity !== undefined,
    unit,
    optional,
  };
}

function takeQuantity(text: string): { name: string; quantity?: number; unit: Unit } {
  const words = text.split(" ");
  const num = (w?: string) => (w === undefined ? undefined : /^\d+([.,]\d+)?$/.test(w) ? Number(w.replace(",", ".")) : NUMBERS[w]);
  const count = (w?: string) => num(w?.replace(/^[xX×]|[xX×]$/g, ""));
  const build = (rest: string[], quantity: number, unit: Unit = "unit") => ({ name: rest.join(" "), quantity, unit });

  // At the start: "2 קילו עגבניות", "קילו וחצי עגבניות", "3 חלב"
  const n = count(words[0]);
  if (n !== undefined && n > 0 && words.length > 1) {
    const unit = unitOf.get(words[1]!);
    if (unit && words.length > 2) return build(words.slice(2), n, unit);
    return build(words.slice(1), n);
  }
  const first = unitOf.get(words[0]!);
  if (first && words.length > 1 && !findExact(text)) {
    if (words[1] === "וחצי" && words.length > 2) return build(words.slice(2), 1.5, first);
    return build(words.slice(1), 1, first);
  }
  // At the end: "חלב 2", "עגבניות 2 קילו"
  const lastUnit = unitOf.get(words.at(-1)!);
  const before = num(words.at(-2));
  if (lastUnit && before && words.length > 2) return build(words.slice(0, -2), before, lastUnit);
  const last = count(words.at(-1));
  if (last && words.length > 1) return build(words.slice(0, -1), last);
  return { name: text, unit: "unit" };
}
