// The only place to change before publishing.
export const SITE = {
  /** Where the site lives. A folder in the address works too. */
  url: (process.env.SITE_URL || "https://muli.example").replace(/\/*$/, "/"),
  description: "כותבים למלי בוואטסאפ מה חסר בבית. הוא מסדר רשימה לפי מחלקות, מחשב כמה יוצא בסופר שלכם ומוצא מבצעים. בלי להתקין כלום.",
  /** Muli's own WhatsApp number, digits only: "972501234567". While empty, the site says "בקרוב". */
  whatsapp: "",
  /** Muli's own mailbox. While empty, the site says it is on its way. */
  email: "",
  /** Who runs Muli: a person or a company. The legal pages name them once this is set. */
  owner: "",
  /** The day the example prices were taken. */
  updated: "24.12.2026",
  /** The day the terms, privacy and accessibility pages last changed. */
  legal: "25.12.2026",
};
export const whatsappLink = SITE.whatsapp && `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent("היי מלי")}`;
