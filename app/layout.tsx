import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, IBM_Plex_Mono, Newsreader } from "next/font/google";
import { Providers } from "@/components/providers";
import { LaunchSplash } from "@/components/launch-splash";
import "./globals.css";

const ui = Hanken_Grotesk({ variable: "--font-ui", subsets: ["latin"] });
const serif = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
});
const mono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500"] });

/**
 * iPhone launch screens (scripts/make-splash.mjs): without them an installed web app opens on a
 * blank white screen until the first page paints. Each one must match a screen size exactly.
 */
const SPLASH: [number, number, number][] = [
  [440, 956, 3],
  [420, 912, 3],
  [402, 874, 3],
  [430, 932, 3],
  [393, 852, 3],
  [428, 926, 3],
  [390, 844, 3],
  [375, 812, 3],
  [414, 896, 3],
  [414, 896, 2],
  [414, 736, 3],
  [375, 667, 2],
];
const startupImage = SPLASH.map(([w, h, r]) => ({
  url: `/splash/splash-${w * r}x${h * r}.png`,
  media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)`,
}));

export const metadata: Metadata = {
  title: { default: "Pageturn", template: "%s · Pageturn" },
  description: "Your PDFs, read aloud.",
  applicationName: "Pageturn",
  appleWebApp: { capable: true, title: "Pageturn", statusBarStyle: "black-translucent", startupImage },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b1411" },
    { media: "(prefers-color-scheme: light)", color: "#eef1ea" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${ui.variable} ${serif.variable} ${mono.variable} h-full antialiased`}>
      <head>
        {/* The very first frame is the night colour, even before the stylesheet arrives (no white flash). */}
        <style dangerouslySetInnerHTML={{ __html: "html{background:#0b1411}" }} />
        {/* Marks the phone platform before first paint, so iPhone and Android each get their native look. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var u=navigator.userAgent,d=document.documentElement;var ios=/iPhone|iPad|iPod/.test(u)||(/Macintosh/.test(u)&&navigator.maxTouchPoints>1);var p=ios?"ios":/Android/.test(u)?"android":"desktop";try{var o=localStorage.getItem("ab-platform");if(o==="ios"||o==="android"||o==="desktop")p=o;}catch(e){}d.dataset.platform=p;try{if(sessionStorage.getItem("ab-splash"))d.dataset.splash="seen";else sessionStorage.setItem("ab-splash","1");}catch(e){}if(window.matchMedia("(display-mode: standalone)").matches||navigator.standalone)d.dataset.standalone="1";})();`,
          }}
        />
      </head>
      <body className="min-h-full bg-background text-foreground">
        <LaunchSplash />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
