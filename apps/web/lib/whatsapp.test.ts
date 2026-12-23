import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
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
  assert.deepEqual(readInbound(wrap({ messages }), "2"), []);
  assert.deepEqual(readInbound(wrap({ statuses: [{}] }), "1"), []);
});
