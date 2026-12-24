import { normalize } from "./catalog.ts";

// What someone writes about their lists. Plain groceries always go to the private one; "למשרד: כוסות" goes to a shared one.

export const PRIVATE = "קניות שלי";
export const MAX_LISTS = 9; // with "new list", exactly the 10 rows of a WhatsApp menu
export const MAX_MEMBERS = 25;
const NAME_LENGTH = 24; // the title of a menu row

/** "list" is how they called it, when they did. */
export type ListMessage =
  | { type: "join"; code: string }
  | { type: "create"; name?: string; rest: string }
  | { type: "lists" }
  | { type: "invite" | "who" | "leave" | "delete" | "cancel" | "open"; list?: string }
  | { type: "rename"; name: string; list?: string }
  | { type: "remove"; person: string; list?: string }
  /** "להוריד אותי מהביצים": they no longer bring it. */
  | { type: "unclaim"; items: string };

export const INVITE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // none that look alike
export const INVITE_LENGTH = 10;

const JOIN = new RegExp(`^הצטרפות(?: לרשימה)?[\\s:]+([${INVITE_LETTERS}]{${INVITE_LENGTH}})[.\\s]*$`, "i");
const CREATE = /^\s*(?:רשימה (?:משותפת )?חדשה|(?:לפתוח|פתח|תפתח|תפתחי|ליצור|צור|תיצור) רשימה(?: חדשה)?)(?: בשם)?(?:\s*:\s*|\s+|$)([^\n]*)\n?([\s\S]*)$/;
const RENAME = /^\s*(?:לשנות|שנה|שנו|תשנה|תשני)(?: את)? ה?שם(?: של (.+?))? ל[-:\s]*(\S[^\n]*)$/;
const LISTS = /^(?:ה?רשימות(?: שלי| שלנו)?|(?:איזה|אילו) רשימות(?: יש(?: לי)?)?|ה?רשימה ה?משותפת|ה?רשימות ה?משותפות)$/;
const GENERIC = /^(?:ה?רשימה(?: ה?משותפת)?|מישהו|עוד מישהו)$/;
const WITH_LIST: [Exclude<ListMessage["type"], "join" | "create" | "lists" | "rename" | "remove" | "unclaim">, RegExp][] = [
  ["cancel", /^(?:לבטל|ביטול|בטל|תבטל)(?: את)?(?: כל)? ה?הזמנ(?:ה|ות)(?: (?:של |ל)(.+))?$/],
  ["invite", /^(?:אפשר |רוצה |רוצים )?(?:להזמין|תזמין|הזמנה|לשתף|שיתוף)(?: (?:עוד )?מישהו)?(?: (?:את |ל)?(.+))?$/],
  ["who", /^מי (?:עוד )?ב(.+)$/],
  ["leave", /^(?:אני )?(?:לעזוב|לצאת|עוזבת?|עוזבים)(?: את | מ| )(.+)$/],
  ["delete", /^(?:למחוק|מחק|תמחקו?|תמחקי)(?: את)? ה?(רשימ(?:ה|ת).*)$/],
  ["open", /^ה?(רשימ(?:ה של|ת) .+)$/],
];
const REMOVE = /^(?:להסיר|תסיר|תסירי|תסירו|הסר|הסירו)(?: את)? (.+?)(?: מה?רשימה(?: ה?משותפת)?| מרשימת (.+))?$/;

const UNCLAIM = /^(?:(?:להוריד|תוריד|תורידי|תורידו|להסיר|תסיר|תסירי|תסירו) אותי (?:מה|מ)|אני (?:כבר )?לא (?:מביאה?|לוקחת?|קונה|אביא|אקח|אקנה) (?:את )?|לבטל (?:את )?ה?(?:שיבוץ|הרשמה|רישום)(?: שלי)? (?:ל|של |מ))(.+)$/;
const ONE = /^(?:(?:רק )?(?:אחד|אדם אחד|איש אחד|1)|עד (?:אחד|1))(?: אנשים)?(?: (?:ל|לכל |על כל |על )?מוצר)?$/;
const UP_TO = /^(?:רק )?(?:עד )?(\d{1,2})(?: אנשים)?(?: (?:ל|לכל |על כל |על )?מוצר)?$/;
const ANY = /^(?:בלי|ללא) הגבלה(?: .*)?$|^כמה שרוצים$/;
/** How many people may sign up for one item. Null is no limit. */
export function readLimit(message: string): number | null | undefined {
  const t = normalize(message);
  if (ONE.test(t)) return 1;
  if (ANY.test(t)) return null;
  const n = Number(t.match(UP_TO)?.[1]);
  return n >= 1 && n <= MAX_MEMBERS ? n : undefined;
}

export function readListMessage(message: string): ListMessage | undefined {
  const code = message.trim().match(JOIN)?.[1];
  if (code) return { type: "join", code: code.toUpperCase() };
  const create = message.match(CREATE);
  if (create) return { type: "create", name: listName(create[1]), rest: create[2]!.trim() };
  const rename = message.match(RENAME), name = listName(rename?.[2]);
  if (rename && name) return { type: "rename", name, ...(rename[1] && { list: rename[1] }) };
  const t = normalize(message);
  if (LISTS.test(t)) return { type: "lists" };
  for (const [type, pattern] of WITH_LIST) {
    const m = t.match(pattern);
    if (m) return { type, ...(m[1] && !GENERIC.test(m[1]) && { list: m[1] }) };
  }
  const off = t.match(UNCLAIM);
  if (off && !/^רשימה/.test(off[1]!)) return { type: "unclaim", items: off[1]! };
  const remove = t.match(REMOVE);
  return remove ? { type: "remove", person: remove[1]!, ...(remove[2] && { list: remove[2] }) } : undefined;
}

/** A name that fits a menu, and can't bring formatting or line breaks into a message. */
export function listName(text: unknown): string | undefined {
  if (typeof text !== "string") return undefined;
  const clean = [...text.replace(/[*_~`:"״\p{C}\s]+/gu, " ").trim()];
  return clean.length ? clean.slice(0, NAME_LENGTH).join("").trim() : undefined;
}

const bare = (t: string) => normalize(t.replace(/:/g, " ")).replace(/^[לבמ]?ה?רשימ(?:ת|ה של) /, "");
/** "המשרד", "למשרד" and "במשרד" are one word here. */
const forms = (word: string) => { const m = word.match(/^[ולבהמש](\S{2,})$/); return m ? [word, m[1]!] : [word]; };

/** Which of these lists they mean. An exact name wins; otherwise every word they wrote has to be in the name. */
export function findLists(said: string, names: string[]): number[] {
  const t = bare(said), all = names.map((n, i) => ({ i, name: bare(n) }));
  const exact = all.filter(({ name }) => name === t || name === t.slice(1) && /^[לבה]/.test(t));
  if (exact.length) return exact.map((x) => x.i);
  const words = t.split(" ").filter(Boolean);
  return words.length ? all.filter(({ name }) => { const known = new Set(name.split(" ").flatMap(forms)); return words.every((w) => forms(w).some((f) => known.has(f))); }).map((x) => x.i) : [];
}

/** "למשרד: כוסות וצלחות". Undefined when what comes before the colon isn't a list, as in "מצרכים: קמח". */
export function splitList(message: string, names: string[]): { found: number[]; said: string; rest: string } | undefined {
  const m = message.match(/^\s*([^\n:]{1,60}?)\s*:(?!\d)\s*([\s\S]*)$/);
  if (!m) return undefined;
  const said = m[1]!.replace(/^(?:תוסיפו?|תוסיפי|להוסיף|הוסף) /, ""), found = findLists(said, names);
  return found.length || /^ל?רשימת /.test(said) ? { found, said, rest: m[2]!.trim() } : undefined;
}
