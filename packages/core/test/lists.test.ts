import assert from "node:assert/strict";
import { test } from "node:test";
import { type Basket, applyOp, findLists, isTaken, listName, parseNew, readLimit, readListMessage, splitList } from "../src/index.ts";

const NAMES = ["קניות שלי", "יום הולדת בגן", "קניות לחג של המשרד", "חג אצל סבתא"];

test("reads requests about lists", () => {
  assert.deepEqual(readListMessage("רשימה חדשה: יום הולדת בגן"), { type: "create", name: "יום הולדת בגן", rest: "" });
  assert.deepEqual(readListMessage("רשימה חדשה: גן\nבלונים, נרות"), { type: "create", name: "גן", rest: "בלונים, נרות" });
  assert.deepEqual(readListMessage("רשימה חדשה"), { type: "create", name: undefined, rest: "" });
  for (const t of ["הרשימות שלי", "רשימות", "רשימה משותפת", "אילו רשימות יש לי?"]) assert.equal(readListMessage(t)?.type, "lists", t);
  assert.deepEqual(readListMessage("להזמין לרשימה"), { type: "invite" });
  assert.deepEqual(readListMessage("להזמין מישהו לרשימת המשרד"), { type: "invite", list: "רשימת המשרד" });
  assert.deepEqual(readListMessage("מי ברשימה?"), { type: "who" });
  assert.deepEqual(readListMessage("לעזוב את יום הולדת בגן"), { type: "leave", list: "יום הולדת בגן" });
  assert.deepEqual(readListMessage("למחוק את הרשימה"), { type: "delete" });
  assert.deepEqual(readListMessage("לבטל הזמנה"), { type: "cancel" });
  assert.deepEqual(readListMessage("לשנות שם ל-חנוכה בגן"), { type: "rename", name: "חנוכה בגן" });
  assert.deepEqual(readListMessage("להסיר את דנה מזרחי מהרשימה"), { type: "remove", person: "דנה מזרחי" });
  assert.deepEqual(readListMessage("הצטרפות abcdefgh23"), { type: "join", code: "ABCDEFGH23" });
});
test("groceries and other requests are left alone", () => {
  for (const t of ["חלב", "הרשימה", "מה ברשימה", "תוריד חלב", "למחוק חלב", "הצטרפות ABC", "סל חדש", "מחק אותי", "רשימה לירקן"]) assert.equal(readListMessage(t), undefined, t);
});
test("finds the list they mean", () => {
  assert.deepEqual(findLists("המשרד", NAMES), [2]);
  assert.deepEqual(findLists("לרשימת הגן", NAMES), [1]);
  assert.deepEqual(findLists("לחג", NAMES), [2, 3]);
  assert.deepEqual(findLists("קניות שלי", NAMES), [0]);
  assert.deepEqual(findLists("פיצה", NAMES), []);
});
test("only a list name before a colon changes where things go", () => {
  assert.deepEqual(splitList("למשרד: כוסות", NAMES), { found: [2], said: "למשרד", rest: "כוסות" });
  assert.deepEqual(splitList("ליום הולדת בגן:\nבלונים\nנרות", NAMES), { found: [1], said: "ליום הולדת בגן", rest: "בלונים\nנרות" });
  assert.deepEqual(splitList("לרשימת הטיול: מים", NAMES)?.found, []);
  for (const t of ["מצרכים: קמח", "חלב", "כוסות למשרד", "למשרד 20:30"]) assert.equal(splitList(t, NAMES), undefined, t);
});
test("names fit a menu and can't format a message", () => {
  assert.equal(listName(" *חג*\n״במשרד״ "), "חג במשרד");
  assert.equal(listName("א".repeat(60))?.length, 24);
  assert.equal(listName(" * "), undefined);
});
test("a stray yes is not a grocery", () => assert.deepEqual(parseNew("כן, לא, חלב").map((i) => i.key), ["חלב"]));
test("asking again for something in the cart makes it yours", () => {
  const item = { key: "חלב", name: "חלב", department: "חלב וביצים", quantity: 1, unit: "unit" as const, optional: false, by: "דנה" };
  const add = (checked: boolean) => applyOp({ id: "1", items: [{ ...item, checked }] } as Basket, { basketId: "1", type: "add", text: "חלב" }).items[0]!;
  assert.equal(add(false).by, "דנה");
  assert.equal(add(true).by, undefined);
});
test("signing up for what others wait for", () => {
  assert.deepEqual(readListMessage("להוריד אותי מהביצים"), { type: "unclaim", items: "ביצים" });
  assert.deepEqual(readListMessage("אני לא מביאה את הקמח"), { type: "unclaim", items: "הקמח" });
  assert.deepEqual(["אדם אחד", "1", "3", "עד 4 אנשים", "בלי הגבלה", "חלב", "0", "99"].map(readLimit), [1, 1, 3, 4, null, undefined, undefined, undefined]);
  const [me, dana] = [{ id: "1", name: "יהב", me: true }, { id: "2", name: "דנה" }];
  const item = (key: string, more = {}) => ({ key, name: key, department: "כללי", quantity: 1, unit: "unit" as const, optional: false, checked: false, ...more });
  const basket: Basket = { id: "5", items: [item("חלב", { takers: [dana] }), item("ביצים"), item("קמח", { checked: true })], list: { id: "7", name: "חג", mine: false, limit: 1, members: [dana, me] } };
  const names = (b: Basket) => b.items.map((i) => `${i.key}:${i.takers?.map((t) => t.name).join("+") ?? ""}${i.checked ? "!" : ""}`).join(" ");
  const all = applyOp(basket, { type: "add", text: "חלב, ביצים, קמח, סוכר", basketId: "5" });
  assert.equal(names(all), "חלב:דנה ביצים:יהב קמח: סוכר:"); // taken, signed up, needed again, new
  assert.equal(names(applyOp(all, { type: "claim", key: "ביצים", on: false, basketId: "5" })), "חלב:דנה ביצים: קמח: סוכר:");
  assert.equal(isTaken(basket, basket.items[0]!), true);
  const open = { ...basket, list: { ...basket.list!, limit: null, mine: true } };
  assert.equal(names(applyOp(open, { type: "add", text: "חלב", basketId: "5" })), "חלב:דנה+יהב ביצים: קמח:!");
  const more = applyOp(open, { type: "add", text: "ביצים 12", basketId: "5" }).items[1]!;
  assert.deepEqual([more.quantity, more.takers], [12, undefined]); // the manager changes the amount
});
