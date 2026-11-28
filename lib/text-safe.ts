/**
 * Control characters some PDFs carry in their text layer (most often the NUL character). The
 * database can't store NUL in text, so a book containing one failed to save with "unsupported
 * Unicode escape sequence". Tabs and line breaks are kept.
 */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function stripControl(s: string): string {
  return s.replace(CONTROL, "");
}

/** Strips control characters from every string in a parsed JSON value. */
export function stripControlDeep<T>(v: T): T {
  if (typeof v === "string") return stripControl(v) as T;
  if (Array.isArray(v)) return v.map(stripControlDeep) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stripControlDeep(x)])) as T;
  return v;
}
