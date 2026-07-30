import { cx } from "@ui/atoms/cx";

/**
 * SolidPicker — the semiotic palette: pick which of the six 3D solids signs a
 * type on the Explore canvas. Shape is type identity, picked once per type;
 * built-in types are read-only, so callers only mount this for custom types
 * (TypeFormDrawer create mode). Each option carries its one-line meaning.
 */

export interface SolidOption {
  id: string;
  label: string;
  /** The one-line semiotic meaning the solid signs. */
  meaning: string;
}

export const SOLID_OPTIONS: readonly SolidOption[] = [
  { id: "sphere", label: "Sphere", meaning: "agents and moments — faces every way" },
  {
    id: "cube",
    label: "Cube",
    meaning: "work, facts, machines — the load-bearing block",
  },
  {
    id: "cylinder",
    label: "Cylinder",
    meaning: "stores and conduits — capacity holding flow",
  },
  {
    id: "octa",
    label: "Octahedron",
    meaning: "decisions and facets — where paths diverge",
  },
  {
    id: "icosa",
    label: "Icosahedron",
    meaning: "many-faceted whole — composed of parts",
  },
  { id: "tetra", label: "Tetrahedron", meaning: "points of pressure, atoms of data" },
];

export interface SolidPickerProps {
  /** The picked solid id ('sphere'|'cube'|'cylinder'|'octa'|'icosa'|'tetra'). */
  value: string;
  onChange: (id: string) => void;
  className?: string;
}

export function SolidPicker({ value, onChange, className }: Readonly<SolidPickerProps>) {
  return (
    <fieldset className={cx("flex flex-col gap-1", className)}>
      <legend className="mb-1.5 text-xs font-semibold tracking-[.06em] text-text-subtle uppercase">
        3D solid — shape is type identity
      </legend>
      {SOLID_OPTIONS.map((option) => (
        <label
          key={option.id}
          className={cx(
            "flex cursor-pointer items-baseline gap-2 rounded-md border px-2.5 py-1.5 text-sm transition-colors",
            option.id === value
              ? "border-accent/45 bg-accent-soft text-text"
              : "border-border-soft text-text-muted hover:text-text",
          )}
        >
          <input
            type="radio"
            name="solid"
            value={option.id}
            checked={option.id === value}
            onChange={() => {
              onChange(option.id);
            }}
            className="translate-y-px accent-(--color-accent)"
          />
          <span className="font-semibold">{option.label}</span>
          <span className="min-w-0 flex-1 text-xs text-text-subtle">
            {option.meaning}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
