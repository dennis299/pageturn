// Draws the launch screens an iPhone shows while Pageturn opens from the home screen.
// Without them iOS shows a blank white screen until the first page paints. Each image has to
// match one screen size exactly, so there is one per iPhone size (portrait).
// Run: node scripts/make-splash.mjs  (writes public/splash/*.png and prints the sizes)
import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

export const SPLASH_SIZES = [
  // [css width, css height, pixel ratio]
  [440, 956, 3], // 16 Pro Max, 17 Pro Max
  [420, 912, 3], // iPhone Air
  [402, 874, 3], // 16 Pro, 17 Pro, 17
  [430, 932, 3], // 14 Pro Max, 15 Plus/Pro Max, 16 Plus
  [393, 852, 3], // 14 Pro, 15, 15 Pro, 16
  [428, 926, 3], // 12/13 Pro Max, 14 Plus
  [390, 844, 3], // 12, 13, 14, 16e
  [375, 812, 3], // X, XS, 11 Pro, 12/13 mini
  [414, 896, 3], // XS Max, 11 Pro Max
  [414, 896, 2], // XR, 11
  [414, 736, 3], // 6/7/8 Plus
  [375, 667, 2], // 6/7/8, SE 2nd/3rd gen
];

const BG = "#0b1411";
const GOLD = "#d9b45a";
const RIBBON = "#d4553b";

function svg(w, h) {
  // The mark (viewBox 58 28 140 204) a fifth of the screen wide, a little above centre, with a
  // soft gold glow so it reads as lit rather than pasted on.
  const mw = Math.round(w * 0.2);
  const mh = Math.round((mw * 204) / 140);
  const x = Math.round((w - mw) / 2);
  const y = Math.round(h * 0.44 - mh / 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <radialGradient id="glow" cx="50%" cy="44%" r="45%">
      <stop offset="0" stop-color="${GOLD}" stop-opacity="0.10"/>
      <stop offset="1" stop-color="${GOLD}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="100%" height="100%" fill="${BG}"/>
  <rect width="100%" height="100%" fill="url(#glow)"/>
  <svg x="${x}" y="${y}" width="${mw}" height="${mh}" viewBox="58 28 140 204">
    <path fill="${GOLD}" fill-rule="evenodd" d="M64 33 H130 A62 62 0 0 1 130 157 H64 Z M112 75 H130 A20 20 0 0 1 130 115 H112 Z"/>
    <path fill="${RIBBON}" d="M64 157 H112 V227 L88 203 L64 227 Z"/>
  </svg>
</svg>`;
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("make-splash.mjs")) {
  mkdirSync("public/splash", { recursive: true });
  for (const [cw, ch, r] of SPLASH_SIZES) {
    const w = cw * r;
    const h = ch * r;
    const out = `public/splash/splash-${w}x${h}.png`;
    writeFileSync(out, await sharp(Buffer.from(svg(w, h))).png({ compressionLevel: 9 }).toBuffer());
    console.log(out);
  }
}
