interface HarpySidebarIconProps {
  scanning?: boolean;
  className?: string;
}

/**
 * Modern editorial vector Harpy Eagle head emblem for the Sidebar.
 * Clean geometric line-art matching the retro-amber terminal palette (no glow, no blur).
 */
export function HarpySidebarIcon({
  scanning = false,
  className = "",
}: HarpySidebarIconProps) {
  return (
    <svg
      viewBox="0 0 48 48"
      width="40"
      height="40"
      fill="none"
      aria-hidden="true"
      data-testid="sidebar-harpy-head"
      className={`shrink-0 select-none ${className}`}
    >
      {/* Signature Harpy double-fanned crown crest plumes */}
      <path
        d="M21 15 L14 6 L19 11 L21 4 L24 12 L28 6 L27 14"
        stroke="var(--dim)"
        strokeWidth="1.5"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      {/* Back crest feathers fanning right */}
      <path
        d="M27 14 L34 9 M28 17 L36 14"
        stroke="var(--decor)"
        strokeWidth="1.35"
        strokeLinecap="square"
      />

      {/* Head & neck silhouette */}
      <path
        d="M16 17 C17 13.5 22 12.5 27 14.5 C31.5 16.5 34 21 33.5 27.5 L37 39 L15 39 L17.5 30 C16.5 27.5 16 25 16 22.5"
        fill="var(--bg-raised)"
        stroke="var(--fg)"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />

      {/* Hooked raptor beak pointing cleanly left */}
      <path
        d="M16.5 18.5 L9.5 20.5 C7.5 21.2 6.8 23.8 8.2 26.8 L10.6 24.4 L16.5 24.4"
        fill="var(--bg)"
        stroke="var(--fg)"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
      {/* Subtle cere / beak line */}
      <path
        d="M10.5 22.4 L15.5 22.4"
        stroke="var(--dim)"
        strokeWidth="1.1"
      />

      {/* Fierce brow ridge + piercing Harpy eye */}
      <path
        d="M17.5 18 L24.5 19.5"
        stroke="var(--fg)"
        strokeWidth="1.6"
        strokeLinecap="square"
      />
      <polygon
        points="19,19.4 23,20 21,22"
        fill={scanning ? "var(--accent)" : "var(--accent)"}
      />

      {/* Facial ruff & dark Harpy breast collar accent */}
      <path
        d="M25.5 19.5 C27.5 22.5 26.5 27 22.5 29.5"
        stroke="var(--dim)"
        strokeWidth="1.25"
      />
      <path
        d="M17 32.5 L24 35 L34.5 31.5"
        stroke="var(--accent-dim)"
        strokeWidth="1.5"
      />
      <path
        d="M16 36.2 L24.5 38.2 L35.8 35"
        stroke="var(--line)"
        strokeWidth="1.25"
      />
    </svg>
  );
}

/**
 * Modern editorial vector illustration of a Harpy Eagle perched sleeping on a branch
 * for the empty Estante state. Calm, clean architectural lines with zero visual clutter.
 */
export function HarpySleepingIllustration() {
  return (
    <svg
      viewBox="0 0 220 164"
      width="176"
      height="132"
      fill="none"
      aria-hidden="true"
      data-testid="estante-empty-harpy"
      className="select-none"
    >
      {/* Subtle geometric branch with small twig */}
      <path
        d="M24 128 L194 102"
        stroke="var(--dim)"
        strokeWidth="2"
        strokeLinecap="square"
      />
      <path
        d="M164 106.5 L182 94"
        stroke="var(--decor)"
        strokeWidth="1.4"
        strokeLinecap="square"
      />

      {/* Long barred Harpy tail hanging calmly below branch */}
      <path
        d="M132 112 L151 109 L161 150 L147 153 Z"
        fill="var(--bg)"
        stroke="var(--dim)"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
      <path
        d="M137 125 L154 122 M141 137 L157 134"
        stroke="var(--decor)"
        strokeWidth="2.2"
      />

      {/* Proud diagonal body & chest */}
      <path
        d="M84 44 C76 54 74 70 84 86 C94 100 112 108 134 108 L142 96 L112 44 Z"
        fill="var(--bg)"
        stroke="var(--fg)"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />

      {/* Massive folded diagonal wing sweeping down-right */}
      <path
        d="M100 42 C118 42 136 54 146 74 L154 107 L132 104 C118 92 106 74 98 54 Z"
        fill="var(--bg-raised)"
        stroke="var(--fg)"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
      {/* Clean geometric wing feather layering lines */}
      <path
        d="M106 54 C122 58 134 68 144 84 M112 68 C126 73 136 82 146 96 M119 82 C130 87 139 94 148 103"
        stroke="var(--dim)"
        strokeWidth="1.2"
      />

      {/* Dark Harpy chest collar stripe */}
      <path
        d="M82 54 C91 58 101 58 108 53"
        stroke="var(--accent-dim)"
        strokeWidth="2"
      />

      {/* Feathered legs & curved talons gripping the branch */}
      <path
        d="M98 96 L103 114 M115 98 L118 112"
        stroke="var(--fg)"
        strokeWidth="4.2"
        strokeLinecap="square"
      />
      <path
        d="M97 114 L94 121 M103 114 L102 122 M109 113 L109 120 M117 112 L115 119 M122 111 L122 118"
        stroke="var(--dim)"
        strokeWidth="1.5"
        strokeLinecap="square"
      />

      {/* Relaxed crown crest plumes */}
      <path
        d="M92 26 L98 15 L102 25 L110 17 L109 27 L119 23 L114 31"
        stroke="var(--dim)"
        strokeWidth="1.4"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />

      {/* Head tucked calmly */}
      <path
        d="M80 34 C81 26 90 23 100 25 C108 27 113 33 112 43 L84 44 C81 42 80 38 80 34 Z"
        fill="var(--bg-raised)"
        stroke="var(--fg)"
        strokeWidth="1.5"
      />

      {/* Hooked beak resting gently down-left */}
      <path
        d="M81 33 L70 36 C67.5 37 67 40 69 43 L72.5 40 L81 40"
        fill="var(--bg)"
        stroke="var(--fg)"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />

      {/* Calm closed sleeping eye */}
      <path
        d="M85 34.5 Q89.5 37.5 94 34.5"
        stroke="var(--accent)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />

      {/* Soft sleeping z Z */}
      <text
        x="126"
        y="29"
        fill="var(--dim)"
        fontSize="11"
        fontFamily="var(--mono)"
      >
        z
      </text>
      <text
        x="137"
        y="19"
        fill="var(--accent)"
        fontSize="13"
        fontFamily="var(--mono)"
        opacity="0.75"
      >
        Z
      </text>
    </svg>
  );
}
