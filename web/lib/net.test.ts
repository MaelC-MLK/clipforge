import assert from "node:assert/strict";
import { test } from "node:test";
import { isPrivateIp, isPushEndpoint, privateUrlError } from "./net.ts";

test("adresses internes refusées", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.18.0.2", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1", "0.0.0.0"])
    assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "2a00:1450::1"]) assert.equal(isPrivateIp(ip), false, ip);
  assert.ok(await privateUrlError(new URL("http://postgres:5432/")));
  assert.ok(await privateUrlError(new URL("http://169.254.169.254/latest")));
  assert.ok(await privateUrlError(new URL("http://[::1]/")));
  assert.equal(await privateUrlError(new URL("https://8.8.8.8/")), null);
});

test("points d'envoi push", () => {
  assert.equal(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc"), true);
  assert.equal(isPushEndpoint("https://web.push.apple.com/abc"), true);
  assert.equal(isPushEndpoint("https://evil.com/fcm.googleapis.com"), false);
  assert.equal(isPushEndpoint("http://fcm.googleapis.com/x"), false);
});
