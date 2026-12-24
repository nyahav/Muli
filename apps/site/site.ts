// The only place to change before publishing.
export const SITE = {
  /** Where the site lives. A folder in the address works too. */
  url: (process.env.SITE_URL || "https://muli.example").replace(/\/*$/, "/"),
  /** Muli's own WhatsApp number, digits only: "972501234567". While empty, the site says "בקרוב". */
  whatsapp: "",
  /** Muli's own mailbox. While empty, the site says it is on its way. */
  email: "",
  updated: "24.12.2026",
};
export const whatsappLink = SITE.whatsapp && `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent("היי מלי")}`;
