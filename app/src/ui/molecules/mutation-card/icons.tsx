/**
 * Action icons for the mutation grammar (approve / edit / delete) — paths
 * verbatim from refit-mock.html's `#i-check` / `#i-pencil` / `#i-trash`
 * symbols. Not yet in the shared `Icon` atom set; local to molecules scope.
 * Decorative (`aria-hidden`) — the owning control carries the label.
 */
interface ActionIconProps {
  size?: number;
  strokeWidth?: number;
}

function svg(
  { size = 13, strokeWidth = 1.8 }: Readonly<ActionIconProps>,
  path: React.ReactNode,
) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {path}
    </svg>
  );
}

export function CheckIcon(props: Readonly<ActionIconProps>) {
  return svg({ strokeWidth: 2.4, ...props }, <path d="M20 6 9 17l-5-5" />);
}

export function PencilIcon(props: Readonly<ActionIconProps>) {
  return svg(props, <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />);
}

export function TrashIcon(props: Readonly<ActionIconProps>) {
  return svg(
    props,
    <>
      <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M10 11v6M14 11v6" />
    </>,
  );
}
