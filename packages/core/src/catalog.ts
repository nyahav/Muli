// Everyday items, grouped the way a supermarket is. "name|alias|alias".
const CATALOG: Record<string, string> = {
  "ירקות ופירות":
    "עגבניות|עגבנייה, עגבניות שרי|שרי, מלפפונים, חסה, בצל, בצל ירוק, בצל סגול, שום, גזר, תפוחי אדמה|תפוא|תפודים, בטטה, פלפלים|גמבה, פלפל אדום, פלפל חריף, חצילים, קישואים|זוקיני, כרוב, כרובית, ברוקולי, פטריות, אבוקדו, לימונים, פטרוזיליה, כוסברה, שמיר, נענע, סלרי, תירס, דלעת, תפוחים|תפוח עץ, בננות, תפוזים, קלמנטינות, ענבים, אבטיח, מלון, אגסים, אפרסקים, תותים|תות, מנגו, אננס, רימונים, קיווי",
  "חלב וביצים":
    "חלב, חלב סויה, חלב שקדים, חלב שיבולת שועל, ביצים, קוטג|קוטג'|גבינת קוטג, גבינה לבנה, גבינה צהובה|גבנצ, גבינה בולגרית|בולגרית, גבינת שמנת, פטה, מוצרלה, פרמזן, צפתית, חמאה, שמנת חמוצה, שמנת מתוקה|שמנת לבישול, יוגורט, לבן, אשל, מעדנים|מעדן, מילקי",
  "לחם ומאפים":
    "לחם, לחם פרוס, חלה|חלות, פיתות, לחמניות, בגט, טורטיות, עוגה, קרואסונים, פריכיות, קרקרים",
  "בשר, עוף ודגים":
    "חזה עוף, כרעיים, שוקיים, פרגיות, עוף, כנפיים, בשר טחון|טחון, סטייק, אנטריקוט, צלי, קבב, נקניקיות, נקניק, פסטרמה, שניצל, סלמון, דגים|דג, דניס, טונה טרייה, אמנון",
  "מזווה":
    "אורז, פסטה|ספגטי, פתיתים, קוסקוס, בורגול, קינואה, עדשים, שעועית, חומוס יבש|גרגירי חומוס, קמח, קמח תירס, סוכר, מלח, פלפל שחור, פפריקה, כמון, כורכום, אבקת אפייה, שמרים, סוכר וניל, שמן, שמן זית, חומץ, רסק עגבניות, עגבניות מרוסקות, רוטב סויה, קטשופ, מיונז, חרדל, טחינה, טונה, זיתים, מלפפונים חמוצים, תירס שימורים, אבקת מרק, דבש, ריבה, שוקולד למריחה|נוטלה, חמאת בוטנים, קורנפלקס, גרנולה, שיבולת שועל, פירורי לחם",
  "סלטים": "חומוס, סלט חצילים, סלט טורקי, מטבוחה",
  "קפואים": "אפונה קפואה, ירקות קפואים, ציפס|צ'יפס, גלידה, פיצה, בורקס, מלוואח, ג'חנון, קרח",
  "חטיפים ומתוקים": "במבה, ביסלי, שוקולד, עוגיות, וופלים|ופלים, חטיפים|חטיף, גרעינים, אגוזים, שקדים, בוטנים, תמרים, סוכריות, מסטיק",
  "שתייה": "מים, סודה, קולה|קוקה קולה, מיץ, מיץ תפוזים, מיץ לימון, בירה, יין, יין אדום, יין לבן, וודקה, קפה, קפה שחור, נס קפה, תה",
  "ניקיון ובית":
    "נייר טואלט, מגבות נייר|נייר סופג, מגבונים, אקונומיקה, סבון כלים|נוזל כלים, אבקת כביסה, ג'ל כביסה, מרכך כביסה|מרכך, נוזל רצפה|נוזל רצפות, ספוגים, שקיות זבל|שקיות אשפה, שקיות סנדוויץ, נייר אפייה, נייר כסף, ניילון נצמד, טבליות למדיח, כוסות חד פעמיות, צלחות חד פעמיות, סוללות",
  "טיפוח ותינוקות": "שמפו, מרכך שיער, סבון, סבון ידיים, משחת שיניים, מברשת שיניים, דאודורנט, תחבושות, קרם הגנה, חיתולים, מטרנה, סימילאק",
  "חיות": "אוכל לכלבים, אוכל לחתולים, חול לחתולים",
};

export const OTHER = "שונות";
export const DEPARTMENTS = [...Object.keys(CATALOG), OTHER];

export function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[֑-ׇ‎‏‪-‮⁦-⁩]/g, "") // vowel points, direction marks
    .replace(/["'`׳״‘’“”]/g, "")
    .replace(/[!?.:;*]+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const FINALS: Record<string, string> = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" };

/** Makes singular and plural meet: עגבנייה, עגבניה and עגבניות all become עגבנ. */
function stem(phrase: string): string {
  return phrase
    .split(" ")
    .map((w) => {
      const s = w.replace(/(יות|ייה|יה|ים|ות|ה)$/, "");
      return (s.length >= 3 ? s : w).replace(/[ךםןףץ]$/, (c) => FINALS[c]!);
    })
    .join(" ");
}

/** Every item in the catalog, by its main name. */
export const ITEM_NAMES = Object.values(CATALOG).flatMap((line) => line.split(", ").map((g) => g.split("|")[0]!));

interface Entry { name: string; department: string }
const byName = new Map<string, Entry>();
const byStem = new Map<string, Entry>();
for (const [department, line] of Object.entries(CATALOG)) {
  for (const group of line.split(", ")) {
    const names = group.split("|");
    const entry = { name: names[0]!, department };
    for (const n of names) {
      byName.set(normalize(n), entry);
      if (!byStem.has(stem(normalize(n)))) byStem.set(stem(normalize(n)), entry);
    }
  }
}

/** The catalog entry this phrase names exactly, allowing for plurals. */
export function findExact(phrase: string): Entry | undefined {
  const p = normalize(phrase);
  return byName.get(p) ?? byStem.get(stem(p));
}

/** Hebrew puts the noun first, so "חלב 3% תנובה" belongs with "חלב". */
export function findDepartment(phrase: string): string | undefined {
  const words = normalize(phrase).split(" ");
  for (let n = words.length; n > 0; n--) {
    const hit = findExact(words.slice(0, n).join(" "));
    if (hit) return hit.department;
  }
  return undefined;
}
