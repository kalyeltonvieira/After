import assert from "node:assert/strict";
import test from "node:test";
import { validateUsername } from "../src/lib/profileRules.js";

test("username validation normalizes case and surrounding whitespace", () => {
  assert.deepEqual(validateUsername("  Kalyelton_01  "), {
    valid: true,
    username: "kalyelton_01",
  });
});

test("username validation enforces the shared 3-30 character rule", () => {
  assert.equal(validateUsername("ab").reasonCode, "length");
  assert.equal(validateUsername("a".repeat(31)).reasonCode, "length");
  assert.equal(validateUsername("abc").valid, true);
  assert.equal(validateUsername("a".repeat(30)).valid, true);
});

test("username validation rejects unsupported characters and reserved names", () => {
  assert.equal(validateUsername("user.name").reasonCode, "characters");
  assert.equal(validateUsername("admin").reasonCode, "reserved");
  assert.equal(validateUsername("AFTER").reasonCode, "reserved");
});

test("username validation rejects missing values", () => {
  assert.equal(validateUsername("").reasonCode, "empty");
  assert.equal(validateUsername(null).reasonCode, "empty");
});
