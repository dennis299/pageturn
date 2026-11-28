/**
 * The opening moment: the Ribbon P on the night colour, exactly where the iPhone launch image
 * (public/splash) draws it, so the still picture seems to come alive. A glint of light crosses
 * the gold foil as the P is pressed in like a foil stamp, the ribbon drops and settles, then the
 * mark lifts away and the screen dissolves into the app. Pure CSS (globals.css, "Launch"), so it
 * plays from the first paint and never blocks the page; once per app session (the head script in
 * layout.tsx marks repeats).
 */
const P = "M64 33 H130 A62 62 0 0 1 130 157 H64 Z M112 75 H130 A20 20 0 0 1 130 115 H112 Z";

export function LaunchSplash() {
  return (
    <div className="launch-splash" aria-hidden>
      <svg viewBox="58 28 140 204" className="launch-mark" focusable="false">
        <defs>
          <clipPath id="launch-p">
            <path d={P} clipRule="evenodd" />
          </clipPath>
          <linearGradient id="launch-glint-fill" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#fff4cf" stopOpacity="0" />
            <stop offset="0.5" stopColor="#fff4cf" stopOpacity="0.95" />
            <stop offset="1" stopColor="#fff4cf" stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* The stamp presses the P and its ribbon together, around the P's own centre. */}
        <g className="launch-stamp">
          <path className="launch-ribbon" fill="#d4553b" d="M64 157 H112 V227 L88 203 L64 227 Z" />
          <path fill="#d9b45a" fillRule="evenodd" d={P} />
          <g clipPath="url(#launch-p)">
            <rect className="launch-glint" x="40" y="20" width="56" height="220" fill="url(#launch-glint-fill)" />
          </g>
        </g>
      </svg>
    </div>
  );
}
