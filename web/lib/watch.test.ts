import assert from "node:assert/strict";
import { test } from "node:test";
import { channelPage } from "./watch.ts";

test("pages de chaînes reconnues", () => {
  assert.deepEqual(channelPage("https://www.youtube.com/@Squeezie"), { platform: "youtube", url: "https://www.youtube.com/@Squeezie/videos", name: "@Squeezie" });
  assert.equal(channelPage("youtube.com/@Squeezie/shorts")?.url, "https://www.youtube.com/@Squeezie/videos");
  assert.equal(channelPage("https://youtube.com/channel/UC123abc")?.url, "https://www.youtube.com/channel/UC123abc/videos");
  assert.equal(channelPage("https://www.twitch.tv/Kameto")?.url, "https://www.twitch.tv/kameto/videos?filter=archives&sort=time");
});

test("vidéos et autres sites refusés", () => {
  assert.equal(channelPage("https://www.youtube.com/watch?v=abc"), null);
  assert.equal(channelPage("https://www.twitch.tv/videos/123"), null);
  assert.equal(channelPage("https://example.com/@moi"), null);
  assert.equal(channelPage("pas une url"), null);
});
