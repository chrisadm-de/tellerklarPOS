import assert from "node:assert/strict";
import { test } from "node:test";
import { isSkippedFromCache } from "./offline-cache.ts";

// C12 (OWASP pass 2026-12-27): the offline cache is plain localStorage — readable
// by any script on the origin and by whoever picks up a shared shop tablet, and it
// survives up to seven days. Customer, staff and money lists must not land there.

test("customer, staff and money lists are never persisted", () => {
  for (const head of ["customers", "staff", "hr", "dues", "invoices", "acct", "gift-cards"]) {
    assert.equal(isSkippedFromCache([head]), true, `${head} must not be cached`);
    assert.equal(isSkippedFromCache([head, "b1", 42]), true, `${head} sub-key must not be cached`);
  }
});

test("the data a till still needs offline is kept", () => {
  for (const head of ["menu", "tables", "orders", "dashboard", "floors"]) {
    assert.equal(isSkippedFromCache([head]), false, `${head} should still be cached`);
  }
});

test("a signed-out phone can never look signed in from the cache", () => {
  assert.equal(isSkippedFromCache(["auth"]), true);
});

test("the kitchen board keeps tickets and stations but nothing else", () => {
  assert.equal(isSkippedFromCache(["kds", "tickets"]), false);
  assert.equal(isSkippedFromCache(["kds", "stations"]), false);
  assert.equal(isSkippedFromCache(["kds", "something"]), true);
});
