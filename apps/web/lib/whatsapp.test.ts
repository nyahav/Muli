import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { cleanName } from "./lists.ts";
import { isSigned, readInbound } from "./whatsapp.ts";

const sign = (b: string, s: string) => "sha256=" + createHmac("sha256", s).update(b).digest("hex");

test("accepts only Meta's signature, and refuses everything without a secret", () => {
  assert.ok(isSigned("חלב", sign("חלב", "s"), "s"));
  assert.ok(!isSigned("חלב!", sign("חלב", "s"), "s"));
  assert.ok(!isSigned("חלב", null, "s"));
  assert.ok(!isSigned("חלב", sign("חלב", ""), ""));
});
test("reads messages, ignores delivery statuses and other numbers", () => {
  const wrap = (value: object) => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "1" }, ...value } }] }] });
  const messages = [{ id: "a", from: "972", type: "text", text: { body: "חלב" } }];
  assert.deepEqual(readInbound(wrap({ messages }), "1"), [{ id: "a", from: "972", type: "text", text: "חלב" }]);
  assert.deepEqual(readInbound(wrap({ messages, metadata: { phone_number_id: "1", display_phone_number: "+1 555-000" }, contacts: [{ wa_id: "1", profile: { name: "אחר" } }, { wa_id: "972", profile: { name: "דנה" } }] }), "1"),
    [{ id: "a", from: "972", type: "text", text: "חלב", name: "דנה", muli: "1555000" }]);
  assert.deepEqual(readInbound(wrap({ messages }), "2"), []);
  assert.deepEqual(readInbound(wrap({ statuses: [{}] }), "1"), []);
});
test("a profile name can't change how a message looks", () => {
  assert.equal(cleanName(" *דנה*\n\u202eכהן_ "), "דנה כהן");
  assert.equal(cleanName("א".repeat(50))?.length, 30);
  assert.equal(cleanName("*\n"), undefined);
  assert.equal(cleanName(undefined), undefined);
});
