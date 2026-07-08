/**
 * "Not a Croissant" walking-medialuna mascot — a hand-built SVG recreation in the
 * brand palette (maroon body, cream lines + legs). Swap for the exact art any time
 * by dropping public/mascot.png and using <img> instead.
 */
export default function Mascot({ size = 40, title = "Not a Croissant" }: { size?: number; title?: string }) {
  const ink = "#3B0A0A";
  const body = "#4d0f10";
  const cream = "#F4E6CE";
  return (
    <svg
      width={size}
      height={size * 1.18}
      viewBox="0 0 128 152"
      fill="none"
      role="img"
      aria-label={title}
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: "block", overflow: "visible" }}
    >
      <g strokeLinejoin="round" strokeLinecap="round">
        {/* soft drop shadow */}
        <path
          d="M66 100 C40 100 20 90 20 68 C12 52 28 34 46 38 C50 24 64 22 66 34 C68 22 82 24 86 38 C104 34 120 52 112 68 C112 90 92 100 66 100 Z"
          fill="#2b0707"
          transform="translate(2,5)"
        />

        {/* legs (behind the body) */}
        <path d="M58 96 L44 132" stroke={ink} strokeWidth="16" fill="none" />
        <path d="M72 96 L84 130" stroke={ink} strokeWidth="16" fill="none" />
        <path d="M58 96 L44 132" stroke={cream} strokeWidth="9" fill="none" />
        <path d="M72 96 L84 130" stroke={cream} strokeWidth="9" fill="none" />

        {/* boots */}
        <path d="M46 124 q-5 2 -12 6 q-6 3 -3 8 q2 3 7 3 l12 0 q3 0 3 -4 l0 -13 z" fill={cream} stroke={ink} strokeWidth="4" />
        <path d="M80 122 l0 13 q0 4 3 4 l13 0 q5 0 3 -5 q-2 -4 -9 -6 q-6 -2 -9 -6 z" fill={cream} stroke={ink} strokeWidth="4" />

        {/* croissant body */}
        <path
          d="M64 98 C38 98 18 88 18 66 C10 50 26 32 44 36 C48 22 62 20 64 32 C66 20 80 22 84 36 C102 32 118 50 110 66 C110 88 90 98 64 98 Z"
          fill={body}
          stroke={ink}
          strokeWidth="6"
        />

        {/* cream segment lines */}
        <g stroke={cream} strokeWidth="4" fill="none">
          <path d="M56 94 C44 82 34 66 34 52" />
          <path d="M60 95 C56 72 54 50 57 34" />
          <path d="M70 95 C74 72 76 50 73 35" />
          <path d="M74 93 C86 82 94 66 94 54" />
        </g>
        {/* central shine */}
        <path d="M62 42 C59 56 59 72 62 86" stroke={cream} strokeWidth="3" fill="none" />
      </g>
    </svg>
  );
}
