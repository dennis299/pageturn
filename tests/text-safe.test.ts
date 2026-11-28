import { describe, expect, it } from "vitest";
import { stripControl, stripControlDeep } from "@/lib/text-safe";

describe("stripControl", () => {
  it("removes the NUL character and other control characters a PDF can carry", () => {
    expect(stripControl("Chap\u0000ter one\u0007")).toBe("Chapter one");
  });
  it("keeps tabs and line breaks", () => {
    expect(stripControl("a\tb\nc\r\nd")).toBe("a\tb\nc\r\nd");
  });
  it("cleans every string in a book upload", () => {
    const body = { title: "Bo\u0000ok", chunks: [{ idx: 0, text: "Hello\u0000 world" }], pageCount: 3 };
    expect(stripControlDeep(body)).toEqual({ title: "Book", chunks: [{ idx: 0, text: "Hello world" }], pageCount: 3 });
  });
});
