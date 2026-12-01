import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanTikTokSettings } from "./tiktok.ts";

test("réglages TikTok : visibilité obligatoire, contenu de marque jamais privé", () => {
  assert.match(String(cleanTikTokSettings({})), /choisis qui peut voir/);
  assert.match(String(cleanTikTokSettings({ privacy: "SELF_ONLY", commercial: true })), /promotion/);
  assert.match(String(cleanTikTokSettings({ privacy: "SELF_ONLY", commercial: true, brandedContent: true })), /Moi seulement/);
  assert.deepEqual(cleanTikTokSettings({ privacy: "PUBLIC_TO_EVERYONE", comment: true, duet: "oui", brandOrganic: true, commercial: true }), {
    privacy: "PUBLIC_TO_EVERYONE",
    comment: true,
    duet: false,
    stitch: false,
    brandOrganic: true,
    brandedContent: false,
  });
});
