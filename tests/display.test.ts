import { describe, expect, it } from "vitest";
import { displayTitle, shortVoiceName } from "@/lib/book/display";

describe("displayTitle", () => {
  it("turns a title set in capitals into title case", () => {
    expect(displayTitle("CHAPTER 4")).toBe("Chapter 4");
    expect(displayTitle("CHAPTER 2: THE WAR OF THE WORLDS")).toBe("Chapter 2: The War of the Worlds");
    expect(displayTitle("DON'T STOP")).toBe("Don't Stop");
  });
  it("leaves titles that already have lower case alone", () => {
    expect(displayTitle("Chapter 3: When the Lamp Went Out")).toBe("Chapter 3: When the Lamp Went Out");
    expect(displayTitle("iPhone and NASA")).toBe("iPhone and NASA");
  });
  it("keeps roman numerals and short capital tokens", () => {
    expect(displayTitle("PART IV")).toBe("Part IV");
    expect(displayTitle("FAQ")).toBe("FAQ");
  });
});

describe("shortVoiceName", () => {
  it("drops the provider in brackets", () => {
    expect(shortVoiceName("Heart (Kokoro)")).toBe("Heart");
    expect(shortVoiceName("Nadine")).toBe("Nadine");
  });
});
