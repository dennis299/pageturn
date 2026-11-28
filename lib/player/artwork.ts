"use client";

/**
 * The picture the lock screen, Control Center and Android's media notification show while a
 * book plays. Phones are fussy here: Android picks the most square image it is given and iOS
 * drops artwork whose stated size doesn't match the file, so a tall cover next to the square app
 * icon loses to the icon. This draws one honest 512×512 square instead: the cover photo over a
 * blurred copy of itself, or, for a book without a photo, its cloth cover with the stamped title.
 */
const SIZE = 512;
const FOIL = "#d9b45a";
const RIBBON = "#c8452f";

type Art = { title: string; author?: string | null; cloth: string; photo: Blob | null };

export async function bookArtwork(art: Art): Promise<string | null> {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext("2d");
  if (!g) return null;

  const img = art.photo ? await decode(art.photo) : null;
  if (img) drawPhoto(g, img);
  else await drawCloth(g, art);
  return canvas.toDataURL("image/jpeg", 0.86);
}

async function decode(blob: Blob): Promise<ImageBitmap | HTMLImageElement | null> {
  try {
    if ("createImageBitmap" in window) return await createImageBitmap(blob);
  } catch {}
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawPhoto(g: CanvasRenderingContext2D, img: ImageBitmap | HTMLImageElement) {
  const w = img.width;
  const h = img.height;
  // Backdrop: the cover stretched to fill and blurred by drawing it tiny, then large
  // (Safari has no canvas filters).
  const tiny = document.createElement("canvas");
  tiny.width = tiny.height = 12;
  const t = tiny.getContext("2d");
  if (t) {
    const s = Math.max(12 / w, 12 / h);
    t.drawImage(img, (12 - w * s) / 2, (12 - h * s) / 2, w * s, h * s);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(tiny, -SIZE * 0.1, -SIZE * 0.1, SIZE * 1.2, SIZE * 1.2);
  }
  g.fillStyle = "rgb(0 0 0 / 0.32)";
  g.fillRect(0, 0, SIZE, SIZE);

  // The whole cover, centred, with a soft shadow so it reads as a book.
  const maxH = SIZE * 0.86;
  const maxW = SIZE * 0.86;
  const s = Math.min(maxW / w, maxH / h);
  const dw = w * s;
  const dh = h * s;
  const x = (SIZE - dw) / 2;
  const y = (SIZE - dh) / 2;
  g.save();
  g.shadowColor = "rgb(0 0 0 / 0.55)";
  g.shadowBlur = 28;
  g.shadowOffsetY = 10;
  g.fillStyle = "#000";
  g.fillRect(x, y, dw, dh);
  g.restore();
  g.drawImage(img, x, y, dw, dh);
}

async function drawCloth(g: CanvasRenderingContext2D, art: Art) {
  // Cloth with a gentle light from the top left.
  g.fillStyle = art.cloth;
  g.fillRect(0, 0, SIZE, SIZE);
  const light = g.createRadialGradient(SIZE * 0.3, SIZE * 0.2, 0, SIZE * 0.3, SIZE * 0.2, SIZE * 0.9);
  light.addColorStop(0, "rgb(255 255 255 / 0.12)");
  light.addColorStop(1, "rgb(0 0 0 / 0.28)");
  g.fillStyle = light;
  g.fillRect(0, 0, SIZE, SIZE);

  // Gold rule inset from the edge, like the shelf covers.
  const inset = SIZE * 0.07;
  g.strokeStyle = "rgb(226 195 115 / 0.45)";
  g.lineWidth = 2;
  g.strokeRect(inset, inset, SIZE - inset * 2, SIZE - inset * 2);

  // The ribbon bookmark.
  g.fillStyle = RIBBON;
  const rx = SIZE * 0.76;
  const rw = SIZE * 0.06;
  const rh = SIZE * 0.13;
  g.beginPath();
  g.moveTo(rx, 0);
  g.lineTo(rx + rw, 0);
  g.lineTo(rx + rw, rh);
  g.lineTo(rx + rw / 2, rh - rw * 0.55);
  g.lineTo(rx, rh);
  g.closePath();
  g.fill();

  const serif = fontFamily("--font-newsreader", "Georgia, 'Times New Roman', serif");
  const sans = fontFamily("--font-ui", "system-ui, sans-serif");
  try {
    await document.fonts?.ready;
  } catch {}

  // Title: as large as fits in at most five lines.
  const maxW = SIZE * 0.7;
  let size = 64;
  let lines: string[] = [];
  for (; size >= 26; size -= 4) {
    g.font = `500 ${size}px ${serif}`;
    lines = wrap(g, art.title, maxW);
    if (lines.length <= 5 && lines.every((l) => g.measureText(l).width <= maxW)) break;
  }
  if (lines.length > 5) lines = [...lines.slice(0, 4), ellipsis(g, lines.slice(4).join(" "), maxW)];
  const lineH = size * 1.12;
  const authorH = art.author ? 44 : 0;
  let y = (SIZE - (lines.length * lineH + authorH)) / 2 + size * 0.85;
  g.textAlign = "center";
  g.fillStyle = FOIL;
  g.shadowColor = "rgb(0 0 0 / 0.35)";
  g.shadowBlur = 2;
  g.shadowOffsetY = 1;
  for (const l of lines) {
    g.fillText(l, SIZE / 2, y);
    y += lineH;
  }
  if (art.author) {
    g.font = `500 22px ${sans}`;
    g.globalAlpha = 0.85;
    g.fillText(ellipsis(g, art.author, maxW), SIZE / 2, y + 18);
    g.globalAlpha = 1;
  }
}

function fontFamily(cssVar: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim();
  return v ? `${v}, ${fallback}` : fallback;
}

function wrap(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && g.measureText(next).width > maxW) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function ellipsis(g: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (g.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && g.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}
