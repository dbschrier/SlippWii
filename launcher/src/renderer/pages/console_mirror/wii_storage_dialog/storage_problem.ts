/**
 * Why Storage could not read a Wii's files, as the person needs it: what is wrong, and whether it
 * fixes itself (Storage keeps trying every few seconds either way).
 */
export type StorageProblem = {
  kind: "no-service" | "busy" | "unreachable" | "other";
  title: string;
  text: string;
  detail?: string;
};

export function storageProblem(message: string, wiiName: string): StorageProblem {
  const m = message.toLowerCase();
  if (m.includes("no file service") || m.includes("econnrefused")) {
    return {
      kind: "no-service",
      title: "This SlippWii can't share its files",
      text: `${wiiName} runs a SlippWii without Storage. Mirroring works; its replays and logs can be read here once it runs a SlippWii with Storage.`,
    };
  }
  if (m.includes("did not answer") || m.includes("one computer at a time") || m.includes("stayed busy")) {
    return {
      kind: "busy",
      title: `${wiiName} is busy`,
      text: "Another computer may be reading its files, or a match is ending. Trying again by itself.",
    };
  }
  if (
    m.includes("hung up") ||
    m.includes("not connected") ||
    m.includes("timed out") ||
    m.includes("ehostunreach") ||
    m.includes("etimedout") ||
    m.includes("econnreset")
  ) {
    return {
      kind: "unreachable",
      title: `Can't reach ${wiiName}`,
      text: "It may have been turned off or left the network. Trying again by itself.",
    };
  }
  return {
    kind: "other",
    title: "Couldn't read the Wii's files",
    text: "Trying again by itself.",
    detail: message,
  };
}
