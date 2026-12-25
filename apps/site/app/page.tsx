import type { Metadata } from "next";
import Link from "next/link";
import { SITE } from "../site.ts";
import { AISLES, Aisles } from "./aisles.tsx";
import { Bottom, Mail, Start, Top } from "./parts.tsx";
import { Hero } from "./shelf.tsx";

export const metadata: Metadata = { alternates: { canonical: SITE.url } };

const QUESTIONS: [string, string][] = [
  ["צריך להתקין משהו?", "לא. כותבים למלי בוואטסאפ כמו לכל אחד. כשנוח לראות את הרשימה גדול, הוא שולח קישור לדף שנפתח בדפדפן."],
  ["כמה זה עולה?", "כלום. מלי בחינם."],
  ["באילו רשתות מלי מכיר מחירים?", "ביוחננוף, ברמי לוי ובאושר עד, לפי הסניף שבחרתם. אפשר להחליף סניף מתי שרוצים, והרשימה נשארת. גם מי שקונה במקום אחר יכול להשתמש ברשימה, במתכונים וברשימות המשותפות."],
  ["מאיפה המחירים, ועד כמה הם מדויקים?", "מהקבצים שהרשתות חייבות לפרסם לפי חוק. מלי קורא אותם כל יום. ירקות ובשר נשקלים, ולכן המחיר שלהם הוא הערכה, והמחיר הקובע הוא תמיד בקופה."],
  ["מלי קונה בשבילי?", "לא. מלי מסדר, מחשב ומזכיר. את הקנייה עושים אתם, בסופר או איפה שנוח לכם."],
  ["ומה אם מלי לא מכיר מוצר?", "הוא נכנס לרשימה בדיוק כמו שכתבתם, פשוט בלי מחיר. כשיש כמה סוגים מלי שואל איזה, וזוכר את התשובה."],
  ["זה עובד בלי קליטה בסופר?", "כן. דף הרשימה שפתחתם נשמר בטלפון. אפשר לסמן מוצרים בלי קליטה, והסימונים נשלחים כשהיא חוזרת."],
  ["מה חברים ברשימה משותפת רואים?", "רק את הרשימה הזו, את השם שלכם בוואטסאפ ומה שהוספתם אליה. הרשימה הפרטית, המתכונים והתפריט נשארים רק שלכם."],
  ["איך מוחקים הכול?", "כותבים למלי ״מחק אותי״. הוא מבקש אישור ומוחק את מה ששמר עליכם. ברשימות משותפות נשאר לחברים מה שכבר הוספתם."],
  ["מתי אפשר להתחיל?", "בקרוב. מלי כבר עובד בקבוצה קטנה, ואנחנו מכינים לו מספר וואטסאפ משלו. כשהוא יהיה מוכן, הכפתור בדף הזה יפתח איתו שיחה."],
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
    { "@type": "FAQPage", inLanguage: "he", mainEntity: QUESTIONS.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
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
          <div>{QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
        </section>
        <section className="end" id="contact" aria-labelledby="contact-title">
          <div className="receipt">
            <p className="shopname">מלי</p>
            <p>העגלה שחושבת בשבילך</p>
            <ul>{AISLES.map((a) => <li key={a.id}><a href={`#${a.id}`}>{a.sign}</a><i /><span>יש</span></li>)}<li><span>אפליקציה להתקין</span><i /><span>אין</span></li></ul>
            <p className="bars" aria-hidden="true" />
            <p>תודה ולהתראות במעבר הבא</p>
          </div>
          <div className="write">
            <h2 id="contact-title">רוצים להגיד משהו?</h2>
            <p>שאלה, רעיון, או מוצר שמלי לא הבין. במייל: <Mail />.</p>
            <p>הפרטים שלכם נשארים שלכם. <Link href="/privacy">כך מלי שומר עליהם</Link>.</p>
            <Start />
          </div>
        </section>
      </main>
      <Bottom />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(facts).replaceAll("<", "\\u003c") }} />
    </>
  );
}
