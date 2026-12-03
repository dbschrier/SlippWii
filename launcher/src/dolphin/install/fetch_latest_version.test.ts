import { describe, expect, it } from "vitest";

import { versionFromGithubRelease } from "./fetch_latest_version";

const release = {
  tag_name: "v3.7.0",
  assets: [
    { name: "playback-3.7.0-Linux.zip", browser_download_url: "https://example.test/linux.zip" },
    { name: "playback-3.7.0-Mac.dmg", browser_download_url: "https://example.test/mac.dmg" },
    { name: "playback-3.7.0-Win.zip", browser_download_url: "https://example.test/win.zip" },
  ],
};

describe("versionFromGithubRelease", () => {
  it("reads the version without its v and each platform's download", () => {
    expect(versionFromGithubRelease(release)).toEqual({
      version: "3.7.0",
      downloadUrls: {
        darwin: "https://example.test/mac.dmg",
        linux: "https://example.test/linux.zip",
        win32: "https://example.test/win.zip",
      },
    });
  });

  it("says which download is missing", () => {
    const noMac = { ...release, assets: release.assets.filter((a) => !a.name.endsWith(".dmg")) };
    expect(() => versionFromGithubRelease(noMac)).toThrow(/-Mac\.dmg/);
  });
});
