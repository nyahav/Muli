import Link from "next/link";
import { Logo } from "../../web/app/logo.tsx";
import { Look } from "./look.tsx";
import { SITE, whatsappLink } from "../site.ts";

/** Becomes the way in on the day Muli has a number. */
export function Start() {
  return whatsappLink
    ? <a className="start" href={whatsappLink}>להתחיל בוואטסאפ</a>
    : <span className="start soon">בקרוב בוואטסאפ</span>;
}

export function Tag({ price, about = false, plain = false }: { price: number; about?: boolean; plain?: boolean }) {
  const [whole, agorot] = price.toFixed(2).split(".");
  return <bdi dir="ltr" className={plain ? "tag plain" : "tag"} role="img" aria-label={`${about ? "בערך " : ""}${whole}.${agorot} ₪`}>{whole}<sup>{agorot}</sup><i>₪</i></bdi>;
}

export function Top({ home = false }: { home?: boolean }) {
  const to = home ? "" : "/";
  return (
    <header className="top">
      <Link href="/" className="home" aria-label="מלי, לדף הבית"><Logo /></Link>
      <nav aria-label="ראשי">
        <Link href={`${to}#aisles`}>איך משתמשים</Link>
        <Link href={`${to}#questions`}>שאלות</Link>
        <Link href={`${to}#contact`}>צור קשר</Link>
        <Look />
      </nav>
    </header>
  );
}

export function Bottom() {
  return (
    <footer className="bottom">
      <div className="shelves">
        <div className="about">
          <Logo />
          <p>העגלה שחושבת בשבילך</p>
          <Start />
        </div>
        <nav aria-labelledby="bottom-site">
          <h2 id="bottom-site">באתר</h2>
          <Link href="/#aisles">איך משתמשים</Link>
          <Link href="/#questions">שאלות ותשובות</Link>
          <Link href="/agent">חיבור סוכן אישי</Link>
          <Link href="/#contact">צור קשר</Link>
        </nav>
        <nav aria-labelledby="bottom-legal">
          <h2 id="bottom-legal">מידע משפטי</h2>
          <Link href="/terms">תנאי שימוש</Link>
          <Link href="/privacy">מדיניות פרטיות</Link>
          <Link href="/accessibility">הצהרת נגישות</Link>
        </nav>
      </div>
      <p className="rights">© {SITE.legal.slice(-4)} מלי. כל הזכויות שמורות.</p>
      <p>המחירים בדף הם דוגמה מ-{SITE.updated}. המחיר הקובע הוא תמיד בקופה. מלי אינו קשור לרשתות השיווק, והשמות שלהן שייכים להן.</p>
    </footer>
  );
}

export function Mail() {
  return SITE.email ? <a href={`mailto:${SITE.email}`}><bdi>{SITE.email}</bdi></a> : <>הכתובת של מלי תתפרסם כאן ממש בקרוב</>;
}
