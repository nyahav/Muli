import type { Metadata } from "next";
import { SITE } from "../../site.ts";
import { Bottom, Mail, Top } from "../parts.tsx";

export const metadata: Metadata = { title: "נגישות", description: "איך האתר של מלי הונגש, ולמי פונים כשמשהו לא עובד.", alternates: { canonical: `${SITE.url}accessibility/` } };

export default function Accessibility() {
  return (
    <>
      <Top />
      <main className="paper" id="main">
        <h1>נגישות</h1>
        <p className="lead">סופר טוב הוא סופר שכולם יכולים להסתובב בו. גם האתר הזה.</p>
        <h2>מה עשינו</h2>
        <ul>
          <li>האתר תוכנן לפי ההנחיות של WCAG 2.2 ברמה AA.</li>
          <li>אפשר להשתמש בכל האתר עם מקלדת בלבד, והמקום הנוכחי מסומן.</li>
          <li>הטקסט גדל עם הגדרות הדפדפן, והניגודיות גבוהה.</li>
          <li>מי שביקש במכשיר שלו פחות תנועה יקבל דף בלי הנפשות.</li>
        </ul>
        <h2>מה עוד לא</h2>
        <p>האתר עוד לא עבר בדיקה של מומחה נגישות חיצוני, וייתכן שפספסנו משהו.</p>
        <h2>משהו לא עובד?</h2>
        <p>ספרו לנו באיזה דף, מה ניסיתם לעשות ובאיזה מכשיר, ונתקן. במייל: <Mail />.</p>
        <p className="small">עודכן ב-{SITE.updated}.</p>
      </main>
      <Bottom />
    </>
  );
}
