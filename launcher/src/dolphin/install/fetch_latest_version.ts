import type { DolphinLaunchType } from "../types";

export type DolphinVersionResponse = {
  version: string;
  downloadUrls: {
    darwin: string;
    linux: string;
    win32: string;
  };
};

/**
 * SlippWii Launcher: the playback Dolphin comes from Slippi's public GitHub releases
 * (project-slippi/Ishiiruka-Playback), not from Slippi's own API, whose address is not in the
 * public code. There is no netplay Dolphin: nothing here plays online.
 */
export const PLAYBACK_RELEASES_URL = "https://api.github.com/repos/project-slippi/Ishiiruka-Playback/releases/latest";

type GithubRelease = {
  tag_name: string;
  assets: { name: string; browser_download_url: string }[];
};

/** The version and each platform's download in a GitHub release ("playback-3.7.0-Mac.dmg" and so on). */
export function versionFromGithubRelease(release: GithubRelease): DolphinVersionResponse {
  const find = (suffix: string): string => {
    const asset = release.assets.find((a) => a.name.endsWith(suffix));
    if (!asset) {
      throw new Error(`The playback Dolphin release ${release.tag_name} has no "${suffix}" download`);
    }
    return asset.browser_download_url;
  };
  return {
    version: release.tag_name.replace(/^v/, ""),
    downloadUrls: {
      darwin: find("-Mac.dmg"),
      linux: find("-Linux.zip"),
      win32: find("-Win.zip"),
    },
  };
}

export async function fetchLatestVersion(
  dolphinType: DolphinLaunchType,
  _includeBeta = false,
): Promise<DolphinVersionResponse> {
  if (dolphinType !== "playback") {
    throw new Error("SlippWii Launcher has no netplay Dolphin");
  }
  const res = await fetch(PLAYBACK_RELEASES_URL, { headers: { Accept: "application/vnd.github+json" } });
  if (!res.ok) {
    throw new Error(`Could not look up the playback Dolphin on GitHub: HTTP ${res.status}`);
  }
  return versionFromGithubRelease((await res.json()) as GithubRelease);
}
