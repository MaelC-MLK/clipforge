import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { bestHours, caption, isProvider, seriesSlots } from "./publish.ts";

test("légende : texte puis hashtags normalisés", () => {
  assert.equal(caption({ title: "", description: " Regarde ça ", hashtags: ["#gaming", "clip du jour", "##fun"] }), "Regarde ça\n\n#gaming #clipdujour #fun");
  assert.equal(caption({ title: "", description: "Seul", hashtags: [] }), "Seul");
});

test("réseaux connus", () => {
  assert.ok(isProvider("tiktok"));
  assert.ok(!isProvider("constructor")); // pas de fuite par le prototype
});

test("jeton du lien public : même valeur que worker/test_worker.py", () => {
  // Le calcul de publicToken (lib/oauth.ts), refait ici pour figer la valeur partagée avec le worker.
  assert.equal(createHmac("sha256", "sel").update("publication:abc").digest("hex"), "afac5cf79658b3eed0b8718e713ce385d6618691b1ac950b6fbf07ae62395484");
});

test("série : chaque jour aux heures données", () => {
  const slots = seriesSlots(new Date(2026, 11, 1, 13, 0), 4, { mode: "daily", times: ["18:30", "12:00"] });
  assert.deepEqual(
    slots.map((d) => [d.getDate(), d.getHours(), d.getMinutes()]),
    [[1, 18, 30], [2, 12, 0], [2, 18, 30], [3, 12, 0]], // 12 h le 1er est déjà passé
  );
});

test("série : toutes les 6 h entre 8 h et 22 h", () => {
  const slots = seriesSlots(new Date(2026, 11, 1, 6, 0), 5, { mode: "interval", hours: 6, from: 8, to: 22 });
  assert.deepEqual(
    slots.map((d) => [d.getDate(), d.getHours()]),
    [[1, 8], [1, 14], [1, 20], [2, 8], [2, 14]],
  );
  assert.deepEqual(seriesSlots(new Date(), 3, { mode: "daily", times: [] }), []);
});

test("heures conseillées : les mieux vues, sinon les heures habituelles", () => {
  const at = (h: number) => new Date(Date.UTC(2026, 10, 20, h - 1)); // heure d'hiver : Paris = UTC + 1
  assert.deepEqual(bestHours([]), { hours: [12, 18, 21], fromStats: false });
  const posts = [
    { at: at(9), views: 100 },
    { at: at(9), views: 300 },
    { at: at(19), views: 5000 },
    { at: at(19), views: 3000 },
    { at: at(13), views: 800 },
    { at: at(13), views: 1200 },
    { at: at(22), views: null },
  ];
  assert.deepEqual(bestHours(posts), { hours: [9, 13, 19], fromStats: true });
});
