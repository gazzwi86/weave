import type { KeyboardEvent } from "react";

/**
 * Shared keyboard handling for the topbar flyouts: Escape closes,
 * ArrowUp/ArrowDown move focus between `[data-menu-item]` descendants,
 * wrapping at both ends.
 */
export function handleMenuKeyDown(
  event: KeyboardEvent<HTMLElement>,
  onClose: () => void,
): void {
  if (event.key === "Escape") {
    event.preventDefault();
    onClose();
    return;
  }
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("[data-menu-item]"),
  ];
  const index = items.findIndex((el) => el === document.activeElement);
  const delta = event.key === "ArrowDown" ? 1 : -1;
  items.at((index + delta) % items.length)?.focus();
}
