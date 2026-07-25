import { cx } from "@ui/atoms/cx";
import { KChip } from "@ui/atoms/KChip";

/**
 * SuggestionChips — the row of tappable prompt suggestions under a chat
 * thread (mock `.cp-chips`, rendered as `.kchip` buttons).
 */
export interface SuggestionChipsProps {
  suggestions: readonly string[];
  onPick: (suggestion: string) => void;
  className?: string;
}

export function SuggestionChips({
  suggestions,
  onPick,
  className,
}: Readonly<SuggestionChipsProps>) {
  if (suggestions.length === 0) return null;
  return (
    <div className={cx("flex flex-wrap gap-1.5", className)}>
      {suggestions.map((s) => (
        <KChip
          key={s}
          label={s}
          onClick={() => {
            onPick(s);
          }}
        />
      ))}
    </div>
  );
}
