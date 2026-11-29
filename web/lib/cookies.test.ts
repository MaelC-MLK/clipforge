import assert from "node:assert/strict";
import { test } from "node:test";
import { cookiesExpiry } from "./cookies.ts";

test("expiration des cookies YouTube : la plus proche parmi ceux de session", () => {
  const line = (name: string, expires: number) => [".youtube.com", "TRUE", "/", "TRUE", String(expires), name, "x"].join("\t");
  const file = ["# Netscape HTTP Cookie File", line("PREF", 100), line("SID", 2_000_000_000), `#HttpOnly_${line("__Secure-3PSID", 1_900_000_000)}`, line("YSC", 0)].join("\n");
  assert.equal(cookiesExpiry(file)?.getTime(), 1_900_000_000_000);
  assert.equal(cookiesExpiry("# Netscape HTTP Cookie File\n"), null);
});
