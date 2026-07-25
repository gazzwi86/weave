"use client";

import { useEffect, useRef } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { Icon } from "@ui/atoms/Icon";
import { handleMenuKeyDown } from "@ui/molecules/topbar-shared/menuKeyNav";

export interface TopbarUser {
  /** Display name — the avatar initials are derived from it. */
  name: string;
  email: string;
}

export interface UserMenuProps {
  user: TopbarUser;
  onProfile: () => void;
  onSignOut: () => void;
  onClose: () => void;
}

const MENU_ITEM_CLASSES =
  "flex w-full cursor-pointer items-center gap-2.5 px-4 py-[9px] text-md text-text-muted outline-none transition-colors hover:bg-hover hover:text-text focus-visible:bg-hover focus-visible:text-text";

/**
 * The mock's user flyout: identity header plus profile / sign-out menu.
 * Focus lands on the first item on open; ArrowUp/Down cycle items, Esc closes.
 */
export function UserMenu({
  user,
  onProfile,
  onSignOut,
  onClose,
}: Readonly<UserMenuProps>) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-menu-item]")?.focus();
  }, []);

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Account"
      className="glass w-[280px] overflow-hidden"
      onKeyDown={(event) => handleMenuKeyDown(event, onClose)}
    >
      <div className="flex items-center gap-2.5 border-b border-border-soft px-4 py-3.5">
        <Avatar variant="user" name={user.name} size={36} />
        <div>
          <div className="text-md font-semibold text-text">{user.name}</div>
          <div className="text-sm text-text-subtle">{user.email}</div>
        </div>
      </div>
      <div className="py-1.5">
        <button
          type="button"
          role="menuitem"
          data-menu-item
          onClick={onProfile}
          className={MENU_ITEM_CLASSES}
        >
          <span className="opacity-75">
            <Icon name="user" />
          </span>
          Profile &amp; preferences
        </button>
        <div className="my-1.5 h-px bg-border-soft" />
        <button
          type="button"
          role="menuitem"
          data-menu-item
          onClick={onSignOut}
          className={MENU_ITEM_CLASSES}
        >
          <span className="opacity-75">
            <Icon name="logout" />
          </span>
          Sign out
        </button>
      </div>
    </div>
  );
}
