import assert from "node:assert/strict";
import { test } from "node:test";
import { type Receipt, readPairzon, readReceipt, receiptLinks } from "./receipts.ts";

const receipt = {
  id: "11111111-2222-3333-4444-555555555555", businessID: "048924d9-4eb1-47eb-8210-07e614beca6f", receiptType: "Purchase", createdDate: "2026-06-25T11:51:26Z", total: 19.2,
  loyaltyID: "7777777", cashierName: "SECRET", additionalData: [{ key: "SECRET", value: "1" }], payments: [{ lastDigits: "9999" }], tBranch: { internalID: "019" },
  items: [
    { name: "אטריות ", itemCode: "7290117035191", quantity: 1, total: 11.9, additionalData: [{ key: "2ב20", value: "-1.90" }] },
    { name: "מלפפון", itemCode: "695", quantity: 0.618, total: 9.2, additionalData: [] },
    { name: "החזר", itemCode: "1", quantity: -1, total: -5 }, { name: "", quantity: 1, total: 1 },
  ],
};

test("keeps the products and nothing personal", () => {
  const r = readReceipt([receipt]) as Receipt;
  assert.deepEqual([r.chain, r.store, r.at, r.total], ["7290803800003", "019", "2026-06-25 11:51:26", 19.2]);
  assert.deepEqual(r.items, [{ code: "7290117035191", name: "אטריות", quantity: 1, paid: 10 }, { code: "695", name: "מלפפון", quantity: 0.618, paid: 9.2 }]);
  assert.doesNotMatch(JSON.stringify(r), /SECRET|7777777|9999|11111111/);
});

test("says what is wrong", () => {
  assert.equal(readReceipt({ ...receipt, businessID: "aaaaaaaa-0000-0000-0000-000000000000" }), "shop");
  assert.equal(readReceipt({ ...receipt, receiptType: "Refund" }), "kind");
  assert.equal(readReceipt({ ...receipt, items: [] }), "kind");
  for (const x of [null, [], {}, "x", { ...receipt, businessID: "00000000-0000-0000-0000-000000000000" }]) assert.equal(readReceipt(x), "gone");
});

test("reads the other company's receipts too", () => {
  const other = { id: receipt.id, businessID: "6d331b2b-3993-4461-ad76-edd9fcf9b304", documentType: "receipt", createdDate: "2026-12-19T18:19:07", total: 27.9, storeInternalID: "514", loyaltyName: "SECRET", payments: [{ name: "SECRET" }],
    items: [{ code: "9441017", name: "עגבניות שרי", quantity: 2, total: 43.36, is_weight: true, additionalInfo: [{ key: "זיכוי", value: "-25.04" }] }, { code: "1", name: "קופון 25 ש&quot;ח", quantity: 1, total: 12.58 }] };
  const r = readPairzon(other) as Receipt;
  assert.deepEqual([r.chain, r.store, r.at, r.total], ["7290873255550", "514", "2026-12-19 18:19:07", 27.9]);
  assert.deepEqual(r.items, [{ code: "9441017", name: "עגבניות שרי", quantity: 2, paid: 18.32, weighed: true }, { code: "1", name: 'קופון 25 ש"ח', quantity: 1, paid: 12.58 }]);
  assert.doesNotMatch(JSON.stringify(r), /SECRET|11111111/);
  assert.equal(readPairzon({ ...other, documentType: "refund" }), "kind");
  assert.equal(readPairzon({ ...other, businessID: "aaaaaaaa-0000-0000-0000-000000000000" }), "shop");
  assert.equal(readPairzon({}), "gone");
  assert.deepEqual(receiptLinks("לחץ: https://public.pairzon.com/1289/AbC123xyz ועוד https://www.tivtaam.co.il/policies"), { ids: ["1289/AbC123xyz"], other: false });
  assert.deepEqual(receiptLinks(`https://public.pairzon.com/${other.businessID}.html?id=${other.id}&p=1289`)!.ids, [`1289/${other.id}`]);
});

test("finds the links, and only at the receipts company", () => {
  const sms = "הגיעה אליך קבלה מיוחננוף, לצפייה: https://wee.ai/r/AbC123xyz בהתאם לתקנון https://tinyurl.com/abc";
  assert.deepEqual(receiptLinks(`${sms}\n${sms}\nhttps://wee.ai/r/Second99`), { ids: ["AbC123xyz", "Second99"], other: false });
  assert.deepEqual(receiptLinks("https://receipts.weezmo.com/cms.html?q=11111111-2222-3333-4444-555555555555&b=1")!.ids, ["11111111-2222-3333-4444-555555555555"]);
  assert.deepEqual(receiptLinks("הקבלה שלך: https://example.com/1"), { ids: [], other: true });
  assert.equal(receiptLinks("https://evilwee.ai/r/AbC123xyz"), undefined);
  assert.equal(receiptLinks("חלב, ביצים"), undefined);
});
