"use client";

import { Icon } from "./chat.tsx";

/** Runs before anything is drawn, so a saved choice never flashes. */
export const SAVED_LOOK = `try{var l=localStorage.getItem("muli-look");if(l==="dark"||l==="light")document.documentElement.dataset.theme=l}catch{}`;

/** Light or dark. Until someone chooses, the site looks like their device. */
export function Look() {
  const turn = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    try { localStorage.setItem("muli-look", root.dataset.theme); } catch { /* the choice lasts until they leave */ }
  };
  return <button className="look" onClick={turn} aria-label="להחליף בין מראה בהיר לכהה" title="בהיר או כהה"><Icon d="M20 14.5A8.5 8.5 0 1 1 9.5 4 7 7 0 0 0 20 14.5" /></button>;
}
