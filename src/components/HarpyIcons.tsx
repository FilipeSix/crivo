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
      viewBox="0 0 40 40"
      width="38"
      height="38"
      fill="none"
      aria-hidden="true"
      data-testid="sidebar-harpy-head"
      className={`shrink-0 select-none ${className}`}
    >
      {/* Crisp obsidian architectural frame (8px nested radius) */}
      <rect
        x="0.75"
        y="0.75"
        width="38.5"
        height="38.5"
        rx="8"
        fill="var(--bg-card)"
        stroke={scanning ? "var(--accent)" : "var(--line-strong)"}
        strokeWidth="1.2"
      />

      {/* Sleek swept-back Harpy crest blades */}
      <path
        d="M16 14 L8 9 L14 16 L7 15 L14 19"
        stroke="var(--dim)"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Fierce geometric Harpy profile facing right */}
      <path
        d="M14 18 L18 12.5 L26 13.5 L33.5 17.5 L31.5 22 L28.5 19.8 L25.5 20.5 L27 28.5 L12.5 28.5 Z"
        fill="var(--bg-deep)"
        stroke="var(--fg)"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />

      {/* Sharp brow ridge + champagne gold eye */}
      <path
        d="M20.5 16 L26 17.4"
        stroke="var(--fg)"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
      <polygon points="21.5,17.2 25.2,17.8 22.8,19.4" fill="var(--accent)" />

      {/* Hooked beak highlight */}
      <path
        d="M27.5 17.5 L32 18.6 L31.2 20.8"
        stroke="var(--accent)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />

      {/* Iconic dark Harpy collar chevron */}
      <path
        d="M14.5 24.5 L20.5 26.5 L26.2 24.2"
        stroke="var(--accent-dim)"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M12 32 H28"
        stroke="var(--line-strong)"
        strokeWidth="1.2"
        strokeLinecap="round"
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
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M164 106.5 L182 94"
        stroke="var(--muted)"
        strokeWidth="1.35"
        strokeLinecap="round"
      />

      {/* Long barred Harpy tail hanging calmly below branch */}
      <path
        d="M132 112 L151 109 L161 150 L147 153 Z"
        fill="var(--bg-card)"
        stroke="var(--dim)"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M137 125 L154 122 M141 137 L157 134"
        stroke="var(--muted)"
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* Proud diagonal body & chest */}
      <path
        d="M84 44 C76 54 74 70 84 86 C94 100 112 108 134 108 L142 96 L112 44 Z"
        fill="var(--bg-card)"
        stroke="var(--fg)"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />

      {/* Massive folded diagonal wing sweeping down-right */}
      <path
        d="M100 42 C118 42 136 54 146 74 L154 107 L132 104 C118 92 106 74 98 54 Z"
        fill="var(--bg-raised)"
        stroke="var(--fg)"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {/* Clean geometric wing feather layering lines */}
      <path
        d="M106 54 C122 58 134 68 144 84 M112 68 C126 73 136 82 146 96 M119 82 C130 87 139 94 148 103"
        stroke="var(--dim)"
        strokeWidth="1.15"
        strokeLinecap="round"
      />

      {/* Dark Harpy chest collar stripe */}
      <path
        d="M82 54 C91 58 101 58 108 53"
        stroke="var(--accent-dim)"
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* Feathered legs & curved talons gripping the branch */}
      <path
        d="M98 96 L103 114 M115 98 L118 112"
        stroke="var(--fg)"
        strokeWidth="3.8"
        strokeLinecap="round"
      />
      <path
        d="M97 114 L94 121 M103 114 L102 122 M109 113 L109 120 M117 112 L115 119 M122 111 L122 118"
        stroke="var(--dim)"
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* Relaxed crown crest plumes */}
      <path
        d="M92 26 L98 15 L102 25 L110 17 L109 27 L119 23 L114 31"
        stroke="var(--dim)"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Head tucked calmly */}
      <path
        d="M80 34 C81 26 90 23 100 25 C108 27 113 33 112 43 L84 44 C81 42 80 38 80 34 Z"
        fill="var(--bg-raised)"
        stroke="var(--fg)"
        strokeWidth="1.4"
      />

      {/* Hooked beak resting gently down-left */}
      <path
        d="M81 33 L70 36 C67.5 37 67 40 69 43 L72.5 40 L81 40"
        fill="var(--bg-card)"
        stroke="var(--fg)"
        strokeWidth="1.4"
        strokeLinejoin="round"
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
