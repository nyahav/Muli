import type { Metadata } from "next";
import Link from "next/link";
import { SITE } from "../site.ts";
import { AISLES, Aisles } from "./aisles.tsx";
import { Bottom, Mail, Start, Top } from "./parts.tsx";
import { Hero } from "./shelf.tsx";

export const metadata: Metadata = { alternates: { canonical: SITE.url } };

interface Question { q: string; a: string; link?: { text: string; to: string } }
const NEVET = "https://www.nevet.org/%D7%AA%D7%A8%D7%95%D7%9E%D7%95%D7%AA/";
const QUESTIONS: Question[] = [
  { q: "צריך להתקין משהו?", a: "לא. כותבים למלי בוואטסאפ כמו לכל אחד. כשנוח לראות את הרשימה גדול, היא שולחת קישור לדף שנפתח בדפדפן." },
  { q: "כמה זה עולה?", a: "כלום. מלי בחינם. ואם אתם מרגישים נדיבים, אפשר להגיד תודה בארוחה לילד שמגיע לבית הספר בלי אוכל. התרומה עוברת ישר לעמותת נבט, ולא דרך מלי.", link: { text: "לתרומה באתר של נבט", to: NEVET } },
  { q: "זה סוכן אישי?", a: "לא. מלי חיה רק בתוך וואטסאפ, והיא מומחית לדבר אחד: הקניות שלכם. אבל אם יש לכם סוכן אישי, כמו Muse או Claude, מלי יודעת להתחבר אליו (בחיבור שנקרא MCP). הסוכן יראה מה חסר, ואם תרשו לו, גם יוסיף ויסמן.", link: { text: "איך מחברים סוכן, צעד אחר צעד", to: "/agent" } },
  { q: "באילו רשתות מלי מכירה מחירים?", a: "ביוחננוף, ברמי לוי ובאושר עד, לפי הסניף שבחרתם. אפשר להחליף סניף מתי שרוצים, והרשימה נשארת. גם מי שקונה במקום אחר יכול להשתמש ברשימה, במתכונים וברשימות המשותפות." },
  { q: "מאיפה המחירים, ועד כמה הם מדויקים?", a: "מהקבצים שהרשתות חייבות לפרסם לפי חוק. מלי קוראת אותם כל יום. ירקות ובשר נשקלים, ולכן המחיר שלהם הוא הערכה, והמחיר הקובע הוא תמיד בקופה." },
  { q: "מלי קונה בשבילי?", a: "לא. מלי מסדרת, מחשבת ומזכירה. את הקנייה עושים אתם, בסופר או איפה שנוח לכם." },
  { q: "ומה אם מלי לא מכירה מוצר?", a: "הוא נכנס לרשימה בדיוק כמו שכתבתם, פשוט בלי מחיר. כשיש כמה סוגים מלי שואלת איזה, וזוכרת את התשובה." },
  { q: "זה עובד בלי קליטה בסופר?", a: "כן. דף הרשימה שפתחתם נשמר בטלפון. אפשר לסמן מוצרים בלי קליטה, והסימונים נשלחים כשהיא חוזרת." },
  { q: "מה חברים ברשימה משותפת רואים?", a: "רק את הרשימה הזו, את השם שלכם בוואטסאפ ומה שהוספתם אליה. הרשימה הפרטית, המתכונים והתפריט נשארים רק שלכם." },
  { q: "איך מוחקים הכול?", a: "כותבים למלי ״מחק אותי״. היא מבקשת אישור ומוחקת את מה ששמרה עליכם. ברשימות משותפות נשאר לחברים מה שכבר הוספתם." },
  { q: "מתי אפשר להתחיל?", a: "בקרוב. מלי כבר עובדת בקבוצה קטנה, ואנחנו מכינים לה מספר וואטסאפ משלה. כשהוא יהיה מוכן, הכפתור בדף הזה יפתח איתה שיחה." },
];

export default function Home() {
  const muli = { "@id": `${SITE.url}#muli` };
  // Who Muli is, for search engines and chats. Only what the page itself says.
  const facts = { "@context": "https://schema.org", "@graph": [
    { "@type": "Organization", ...muli, name: "מלי", alternateName: "Muli", url: SITE.url, logo: `${SITE.url}apple-icon.png`, ...(SITE.email && { email: SITE.email }) },
    { "@type": "WebSite", name: "מלי", alternateName: "Muli", url: SITE.url, inLanguage: "he", publisher: muli },
    {
      "@type": "SoftwareApplication", name: "מלי", alternateName: "Muli", url: SITE.url, description: SITE.description, inLanguage: "he", publisher: muli,
      applicationCategory: "ShoppingApplication", operatingSystem: "WhatsApp", image: `${SITE.url}share.png`,
      offers: { "@type": "Offer", price: 0, priceCurrency: "ILS", availability: `https://schema.org/${SITE.whatsapp ? "InStock" : "PreOrder"}` },
    },
    { "@type": "FAQPage", inLanguage: "he", mainEntity: QUESTIONS.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
  ] };
  return (
    <>
      <a className="skip" href="#main">דילוג לתוכן</a>
      <Top home />
      <main id="main">
        <Hero />
        <Aisles />
        <section className="ask" id="questions" aria-labelledby="questions-title">
          <h2 id="questions-title">שאלות ותשובות</h2>
          <div>{QUESTIONS.map(({ q, a, link }) => <details key={q}><summary>{q}</summary><p>{a}{link && <> <Link href={link.to} {...(link.to.startsWith("https") && { target: "_blank", rel: "noopener" })}>{link.text}</Link></>}</p></details>)}</div>
        </section>
        <section className="end" id="contact" aria-labelledby="contact-title">
          <div className="receipt">
            <p className="shopname">מלי</p>
            <p>העגלה שחושבת בשבילך</p>
            <ul>{AISLES.map((a) => <li key={a.id}><a href={`#${a.id}`}>{a.sign}</a><i /><span>יש</span></li>)}<li><Link href="/agent">חיבור לסוכן חכם</Link><i /><span>יש</span></li><li><span>אפליקציה להתקין</span><i /><span>אין</span></li></ul>
            <p className="bars" aria-hidden="true" />
            <p>תודה ולהתראות במעבר הבא</p>
          </div>
          <div className="write">
            <h2 id="contact-title">רוצים להגיד משהו?</h2>
            <p>שאלה, רעיון, או מוצר שמלי לא הבינה. במייל: <Mail />.</p>
            <p>הפרטים שלכם נשארים שלכם. <Link href="/privacy">כך מלי שומרת עליהם</Link>.</p>
            <Start />
          </div>
        </section>
      </main>
      <Bottom />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(facts).replaceAll("<", "\\u003c") }} />
    </>
  );
}
