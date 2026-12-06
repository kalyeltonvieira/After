import test from "node:test";
import assert from "node:assert/strict";
import { fileGraphNodeId, symbolGraphNodeId } from "../server/services/graphIds.js";

test("file graph IDs do not collide when punctuation normalizes to the same slug", () => {
  const hyphenated = fileGraphNodeId("src/a-b.ts");
  const underscored = fileGraphNodeId("src/a_b.ts");

  assert.notEqual(hyphenated, underscored);
  assert.match(hyphenated, /^file_v2_[a-f0-9]{32}$/);
  assert.match(underscored, /^file_v2_[a-f0-9]{32}$/);
});

test("file graph IDs are stable and normalize path separators", () => {
  assert.equal(fileGraphNodeId("src\\services\\auth.ts"), fileGraphNodeId("src/services/auth.ts"));
  assert.equal(fileGraphNodeId("./src/services/auth.ts"), fileGraphNodeId("src/services/auth.ts"));
  assert.equal(fileGraphNodeId("src/services/auth.ts"), fileGraphNodeId("src/services/auth.ts"));
});

test("symbol graph IDs distinguish paths and symbol kinds", () => {
  const first = symbolGraphNodeId("src/a-b.ts", "Auth", "function");
  const second = symbolGraphNodeId("src/a_b.ts", "Auth", "function");
  const classWithSameName = symbolGraphNodeId("src/a-b.ts", "Auth", "class");

  assert.notEqual(first, second);
  assert.notEqual(first, classWithSameName);
  assert.match(first, /^symbol_v2_[a-f0-9]{32}$/);
});

test("symbol graph IDs use unambiguous, normalized identity components", () => {
  assert.equal(
    symbolGraphNodeId("src/á.ts", "Café", "function"),
    symbolGraphNodeId("src/a\u0301.ts", "Cafe\u0301", "function")
  );
  assert.notEqual(
    symbolGraphNodeId("src/a.ts", "bc", "function"),
    symbolGraphNodeId("src/ab.ts", "c", "function")
  );
});
