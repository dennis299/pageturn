/** Small words that stay lower case inside a title. */
const MINOR = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "nor", "of", "on", "or", "the", "to", "vs", "via", "with"]);
const ROMAN = /^m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/;

/**
 * A chapter or book title as it should read on screen. PDFs often set headings in capitals
 * ("CHAPTER 4: THE LONG ROAD"), which shouts in the player and on the lock screen: titles
 * written entirely in capitals become title case ("Chapter 4: The Long Road"), keeping roman
 * numerals ("PART IV" becomes "Part IV"). Anything with lower-case letters is left alone.
 */
export function displayTitle(title: string): string {
  const letters = title.replace(/[^\p{L}]/gu, "");
  if (letters.length < 4 || letters !== letters.toUpperCase()) return title;
  return title.toLowerCase().replace(/(^|[:.!?—–-]\s*)?(\p{L}[\p{L}'’]*)/gu, (_m, lead: string | undefined, w: string, at: number) => {
    const starts = at === 0 || lead !== undefined;
    let out: string;
    if (ROMAN.test(w) && w.length > 0) out = w.toUpperCase();
    else if (!starts && MINOR.has(w)) out = w;
    else out = w[0].toUpperCase() + w.slice(1);
    return (lead ?? "") + out;
  });
}

/** A voice's short name for tight spaces: "Heart (Kokoro)" becomes "Heart". */
export function shortVoiceName(name: string): string {
  return name.replace(/\s*\(.*\)\s*$/, "").trim() || name;
}
