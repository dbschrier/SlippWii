/** A name a friend's launcher sent, made a plain file or folder name: no path characters, and not
 * only dots (this folder, or the one above it) */
export function safeName(s: string): string {
  const name = s.replace(/[^A-Za-z0-9 _.-]/g, "").trim();
  return /^\.*$/.test(name) ? "Wii" : name;
}
