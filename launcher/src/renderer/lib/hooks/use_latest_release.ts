import React from "react";

/**
 * The newest SlippWii release's version, looked up once per launch (from the release's signed
 * manifest, as Wii Setup does); null until known, or when offline.
 */
let cached: Promise<string | null> | null = null;

export function useLatestRelease(): string | null {
  const [latest, setLatest] = React.useState<string | null>(null);
  React.useEffect(() => {
    cached =
      cached ??
      window.electron.cardSetup
        .latestRelease()
        .then((r) => r.version)
        .catch(() => null);
    let alive = true;
    void cached.then((v) => alive && setLatest(v));
    return () => {
      alive = false;
    };
  }, []);
  return latest;
}
