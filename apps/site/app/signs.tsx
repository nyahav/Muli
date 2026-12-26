"use client";

import { type MouseEvent, useRef, useState } from "react";
import { Cart } from "./cart.tsx";

const TRIP_MS = 1150;

/** The way to each aisle is a cart. The one you choose drives off to the left, and the others lose their balance. */
export function Signs({ aisles }: { aisles: { id: string; sign: string }[] }) {
  const [going, setGoing] = useState<string>();
  const list = useRef<HTMLUListElement>(null);

  const go = (e: MouseEvent, id: string) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || matchMedia("(prefers-reduced-motion: reduce)").matches) return; // an ordinary link
    e.preventDefault();
    if (going) return;
    const carts = Array.from(list.current!.children) as HTMLElement[], at = aisles.findIndex((a) => a.id === id), mine = carts[at]!.getBoundingClientRect();
    carts.forEach((cart, i) => {
      const box = cart.getBoundingClientRect(), gap = Math.max(0, mine.left - box.right), ahead = mine.left - box.left, inTheWay = Math.abs(box.top - mine.top) < 20 && ahead > 0;
      cart.style.setProperty("--trip", `${-mine.right - 60}px`);
      // Those in its way are thrown up when it reaches them: it gathers speed evenly, after a short pull back. The rest tip over and fall.
      cart.style.setProperty("--when", `${inTheWay ? Math.round(TRIP_MS * (0.14 + 0.86 * Math.sqrt(gap / (mine.right + 60)))) : 90 + Math.abs(i - at) * 70}ms`);
      cart.style.setProperty("--spin", `${(i % 2 ? 1 : -1) * (70 + (i * 47) % 90)}deg`);
      cart.dataset.end = i === at ? "drive" : inTheWay ? "fly" : "fall";
    });
    setGoing(id);
    setTimeout(() => {
      const aisle = document.getElementById(id)!;
      history.pushState(null, "", `#${id}`);
      aisle.scrollIntoView();
      aisle.focus({ preventScroll: true });
    }, TRIP_MS - 150);
    setTimeout(() => setGoing(undefined), TRIP_MS + 900); // back on their wheels, out of sight
  };
  return (
    <ul ref={list} className={going ? "going" : undefined}>{aisles.map((a, i) => (
      <li key={a.id}>
        <a href={`#${a.id}`} onClick={(e) => go(e, a.id)}>
          <Cart n={i + 1} sign={a.sign} />
        </a>
      </li>
    ))}</ul>
  );
}
