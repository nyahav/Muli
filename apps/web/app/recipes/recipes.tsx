"use client";

import { type Dish, IDEAS, MAX_SERVINGS, type Recipe, type Total, countItems, dishKey, factorOf, formatCooking, normalize, parseRecipe, planDish, recipeText } from "@muli/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { RecipesState } from "../../lib/recipes.ts";
import { Logo } from "../logo.tsx";
import { PriceTag } from "../parts.tsx";

type Screen = { show: "all" } | { show: "dish"; recipe: Recipe; id?: string } | { show: "write"; text: string; id?: string };
const WHOLE = 8; // a cake stays a whole cake

const post = (body: object, signal?: AbortSignal) =>
  fetch("/api/recipes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: signal ?? AbortSignal.timeout(15_000) });

/** A link from WhatsApp carries a one-time secret after "#". */
async function openLink() {
  const token = location.hash.slice(1);
  if (!/^[\w-]{22}$/.test(token)) return;
  await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
  history.replaceState(null, "", location.pathname);
}

export function Recipes() {
  const [state, setState] = useState<RecipesState | "expired" | "error">();
  const [screen, setScreen] = useState<Screen>({ show: "all" });
  const [failed, setFailed] = useState(false);
  const router = useRouter();

  const load = useCallback(async () => {
    try {
      await openLink();
      const r = await fetch("/api/recipes", { signal: AbortSignal.timeout(15_000) });
      setState(r.status === 401 ? "expired" : r.ok ? await r.json() : "error");
    } catch { setState("error"); }
  }, []);
  useEffect(() => {
    void load();
    // The phone's back button returns to all recipes, not out of the page.
    const back = () => setScreen({ show: "all" });
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [load]);

  const open = (next: Screen) => {
    if (screen.show === "all") history.pushState(null, "", location.pathname);
    setScreen(next);
    setFailed(false);
    scrollTo(0, 0);
  };
  /** Sends a change. Returns false, and says so, when it didn't go through. */
  const send = async (body: object): Promise<boolean> => {
    setFailed(false);
    try {
      const r = await post(body);
      if (r.status === 401) { setState("expired"); return false; }
      if (!r.ok) throw new Error();
      setState(await r.json());
      return true;
    } catch { setFailed(true); return false; }
  };

  if (state === "expired" || state === "error" || !state) {
    return (
      <main className="notice" aria-busy={!state}>
        <Logo />
        {!state && <p role="status">רגע, מתגלגל בין המדפים.</p>}
        {state === "expired" && <><h1>הקישור כבר לא בתוקף</h1><p>כתבו למלי בוואטסאפ ״מתכונים״, ותקבלו קישור חדש.</p></>}
        {state === "error" && <><h1>לא הצלחתי לטעון את המתכונים</h1><p>בדקו את החיבור ונסו שוב.</p><button className="primary" onClick={() => { setState(undefined); void load(); }}>לנסות שוב</button></>}
      </main>
    );
  }

  const trouble = <p className="status" role="status">{failed && "לא הצלחתי לשמור. בדקו את החיבור ונסו שוב."}</p>;
  if (screen.show === "write") {
    return <Write start={screen.text} trouble={trouble} onRead={async (recipe) => {
      if (await send({ type: "save", recipe, id: screen.id })) open({ show: "dish", recipe });
    }} />;
  }
  if (screen.show === "dish") {
    const saved = state.own.find((s) => dishKey(s.recipe.name) === dishKey(screen.recipe.name));
    const { recipe } = screen;
    const usual = recipe.source === "idea" && recipe.servings < WHOLE ? state.servings ?? recipe.servings : recipe.servings;
    return (
      <DishScreen key={recipe.name} recipe={recipe} servings={usual} trouble={trouble}
        onAdd={async (dish) => { if (await send({ type: "add", ...dish })) router.push("/l"); }}
        onEdit={() => open({ show: "write", text: recipeText(recipe), id: saved?.id })}
        onDelete={saved && (async () => { if (await send({ type: "delete", id: saved.id })) history.back(); })} />
    );
  }
  return <All state={state} trouble={trouble} open={open} takeOff={(id) => void send({ type: "takeOff", id })} />;
}

function All({ state, trouble, open, takeOff }: { state: RecipesState; trouble: React.ReactNode; open: (s: Screen) => void; takeOff: (id: string) => void }) {
  const [search, setSearch] = useState("");
  const words = normalize(search).split(" ").filter(Boolean);
  // Searching "גזר" also finds dishes made with carrots.
  const fits = (r: Recipe, names = [r.name]) => words.every((w) => names.some((n) => normalize(n).includes(w)) || r.ingredients.some((i) => normalize(i.name).includes(w)));
  const saved = new Set(state.own.map((s) => dishKey(s.recipe.name)));
  const own = state.own.filter((s) => fits(s.recipe));
  const ideas = IDEAS.filter((i) => !saved.has(dishKey(i.recipe.name)) && fits(i.recipe, i.names));
  const card = (r: Recipe, id?: string) => (
    <li key={r.name}>
      <button className="row" onClick={() => open({ show: "dish", recipe: r, id })}>
        <span className="name">{r.name}<small className="line">{r.ingredients.slice(0, 4).map((i) => i.name).join(", ")}</small></span>
      </button>
    </li>
  );
  return (
    <div className="page">
      <header><Logo /><h1>מתכונים</h1><Link className="quiet link" href="/l">לרשימה</Link></header>
      {trouble}
      <main>
        <div className="add">
          <input type="search" aria-label="חיפוש מתכון או מצרך" placeholder="מה מבשלים?" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="secondary" onClick={() => open({ show: "write", text: "" })}>מתכון חדש</button>
        </div>
        {state.inBasket.length > 0 && !search && (
          <section>
            <h2 className="department">בסל עכשיו</h2>
            <ul>{state.inBasket.map((r) => (
              <li key={r.id} className="row still"><span className="name">{r.name}<small className="line">ל-{r.servings}</small></span>
                <button className="remove" aria-label={`להוריד את ${r.name} מהסל`} onClick={() => takeOff(r.id)}>להוריד</button></li>
            ))}</ul>
          </section>
        )}
        {own.length > 0 && <section><h2 className="department">המתכונים שלי</h2><ul>{own.map((s) => card(s.recipe, s.id))}</ul></section>}
        {ideas.length > 0 && <section><h2 className="department">הצעות של מלי</h2><ul>{ideas.map((i) => card(i.recipe))}</ul></section>}
        {!own.length && !ideas.length && (
          <section className="empty"><h2>לא מצאתי ״{search}״</h2><p>אפשר להדביק מתכון, ואהפוך אותו לרשימת קניות.</p></section>
        )}
      </main>
    </div>
  );
}

function DishScreen({ recipe, servings: start, trouble, onAdd, onEdit, onDelete }: {
  recipe: Recipe; servings: number; trouble: React.ReactNode; onAdd: (d: Dish) => Promise<void>; onEdit: () => void; onDelete?: () => Promise<void>;
}) {
  const [dish, setDish] = useState(() => planDish(recipe, start));
  const [total, setTotal] = useState<Total>();
  const [busy, setBusy] = useState(false);
  const { servings, have } = dish;
  const toBuy = recipe.ingredients.filter((i) => !have.includes(i.key));

  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(() => {
      post({ type: "cost", ...dish }, stop.signal).then((r) => (r.ok ? r.json() : undefined)).then((r) => setTotal(r?.total), () => { /* the price is a bonus */ });
    }, 250);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [dish]);

  const tick = (key: string, on: boolean) => setDish({ ...dish, have: on ? [...have, key] : have.filter((k) => k !== key) });
  const without = total ? [...total.ask, ...total.missing] : [];
  return (
    <div className="page">
      <header>
        <button className="quiet" onClick={() => history.back()}>חזרה</button>
        <h1>{recipe.name}</h1>
        {total && total.priced > 0 && <PriceTag price={total.total} deal about={total.about} />}
      </header>
      {trouble}
      <main>
        <div className="controls">
          <div className="stepper" role="group" aria-label="כמה סועדים">
            <button aria-label="עוד" disabled={servings >= MAX_SERVINGS} onClick={() => setDish({ ...dish, servings: servings + 1 })}>+</button>
            <output>{servings}</output>
            <button aria-label="פחות" disabled={servings <= 1} onClick={() => setDish({ ...dish, servings: servings - 1 })}>−</button>
          </div>
          <strong className="people">{servings === 1 ? "סועד אחד" : "סועדים"}</strong>
        </div>
        <p className="note">
          {recipe.source === "idea" && "הצעה של מלי. "}
          {total && total.priced > 0 && `המחיר הוא לכל האריזות שצריך לקנות${without.length ? `, בלי ${without.join(", ")}` : ""}. `}
        </p>
        <section>
          <h2 className="department">מה כבר יש בבית?</h2>
          <p className="note above">סימנתי מה שיש ברוב הבתים. מה שלא מסומן ייכנס לרשימה.</p>
          <ul>{recipe.ingredients.map((i) => (
            <li key={i.key}>
              <label className="row">
                <input type="checkbox" checked={have.includes(i.key)} onChange={(e) => tick(i.key, e.target.checked)} />
                <span className="name">{i.name}{i.optional && <small> (לא חובה)</small>}</span>
                <span className="amount">{formatCooking(i, factorOf(dish))}</span>
              </label>
            </li>
          ))}</ul>
        </section>
        {recipe.steps && <section><h2 className="department">אופן ההכנה</h2><p className="steps">{recipe.steps}</p></section>}
        <div className="controls after">
          <button className="quiet" onClick={onEdit}>לערוך את המתכון</button>
          {onDelete && <button className="remove" onClick={() => void onDelete()}>למחוק מהמתכונים שלי</button>}
        </div>
      </main>
      <footer>
        <button className="primary" disabled={!toBuy.length || busy} onClick={() => { setBusy(true); void onAdd(dish).finally(() => setBusy(false)); }}>
          {toBuy.length ? `להוסיף ${countItems(toBuy.length)} לרשימה` : "הכול כבר בבית"}
        </button>
      </footer>
    </div>
  );
}

function Write({ start, trouble, onRead }: { start: string; trouble: React.ReactNode; onRead: (r: Recipe) => Promise<void> }) {
  const [text, setText] = useState(start);
  const [problem, setProblem] = useState(false);
  const found = parseRecipe(text);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (found) void onRead(found); else setProblem(true);
  };
  return (
    <form className="page" onSubmit={submit}>
      <header><button type="button" className="quiet" onClick={() => history.back()}>חזרה</button><h1>{start ? "עריכת מתכון" : "מתכון חדש"}</h1></header>
      {trouble}
      <main>
        <label className="note above" htmlFor="recipe">שם המתכון בשורה הראשונה, ואחריו מצרך בכל שורה. אפשר להדביק מתכון שלם.</label>
        <textarea id="recipe" rows={14} maxLength={8000} value={text} placeholder={"פנקייק\nל-4 סועדים\n2 כוסות קמח\n2 ביצים\nכוס חלב"} onChange={(e) => { setText(e.target.value); setProblem(false); }} />
        <p className="note" role="status">
          {problem && "לא מצאתי מצרכים. כתבו כל מצרך בשורה נפרדת, למשל ״2 כוסות קמח״."}
          {!problem && found && `זיהיתי: ${found.name}, ל-${found.servings}${found.servingsKnown ? "" : " (לא כתוב לכמה)"}. ${found.ingredients.map((i) => `${formatCooking(i)} ${i.name}`.trim()).join(", ")}.`}
        </p>
      </main>
      <footer><button className="primary">לשמור ולהמשיך</button></footer>
    </form>
  );
}
