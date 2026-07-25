import { cx } from "./cx";

/**
 * Avatar — the mock's `.agent-cell .av` family plus the `.avatar-btn` surface:
 * - `person`: round, raised surface, initials (prov:Person)
 * - `user`:   round, accent gradient, initials (the signed-in user chip)
 * - `ai`:     7px-radius square, violet, sparkles icon (prov:SoftwareAgent)
 * - `mcp`:    7px-radius square, teal, zap icon (SoftwareAgent · MCP)
 */
export type AvatarVariant = "person" | "user" | "ai" | "mcp";

const VARIANT_CLASSES: Record<AvatarVariant, string> = {
  person: "rounded-full bg-raised border-border-strong text-text-muted",
  user: "rounded-full border-none bg-accent-gradient text-on-accent",
  ai: "rounded-[7px] bg-[rgb(167_139_250/0.14)] border-[rgb(167_139_250/0.4)] text-[#C4B5FD]",
  mcp: "rounded-[7px] bg-[rgb(45_212_191/0.12)] border-[rgb(45_212_191/0.45)] text-[#5EEAD4]",
};

export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w.charAt(0))
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export interface AvatarProps {
  name: string;
  variant?: AvatarVariant;
  /** Box size in px (mock uses 22–36; tables use 24). */
  size?: number;
  className?: string;
}

const AGENT_ICONS: Record<"ai" | "mcp", string> = {
  // #i-sparkles / #i-zap from the mock's symbol sheet
  ai: "m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9Z",
  mcp: "M13 2 3 14h8l-1 8 11-13h-8z",
};

export function Avatar({
  name,
  variant = "person",
  size = 24,
  className,
}: Readonly<AvatarProps>) {
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      className={cx(
        "inline-flex items-center justify-center shrink-0 border font-bold",
        VARIANT_CLASSES[variant],
        className,
      )}
      // Initials scale with the box (mock: 30px → 12px, 36px → 14px, tables 10px).
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.4)),
      }}
    >
      {variant === "person" || variant === "user" ? (
        initialsOf(name)
      ) : (
        <svg
          width={size / 2}
          height={size / 2}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d={AGENT_ICONS[variant]} />
        </svg>
      )}
    </span>
  );
}
