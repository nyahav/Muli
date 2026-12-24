// Light, dark, or like the phone. Kept on this device only, because each screen is used in its own light.
export type Theme = "phone" | "light" | "dark";
const KEY = "muli-theme";

/** Runs before the first paint, so a dark page never flashes white. */
export const EARLY = `try{var t=localStorage.getItem("${KEY}");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch(e){}`;

export function readTheme(): Theme {
  const now = document.documentElement.dataset.theme;
  return now === "dark" || now === "light" ? now : "phone";
}

/** False when the phone refused to keep it, as in private mode. It still applies until the page closes. */
export function setTheme(theme: Theme): boolean {
  if (theme === "phone") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try {
    if (theme === "phone") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
    return true;
  } catch { return false; }
}
