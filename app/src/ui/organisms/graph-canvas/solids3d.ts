import * as THREE from "three";
import SpriteText from "three-spritetext";

import {
  kindShelves,
  SHELF_CENTER_Y,
  SHELF_GAP,
  type KindMeta,
  type StratumMeta,
} from "./model";

/**
 * The six-solid semiotic node vocabulary + the kind-shelf "rails" overlay —
 * everything in the 3D scene that is made of real three.js objects. Shape is
 * type identity: each kind carries a `solid` id (KindSchema), rendered as one
 * of six solids. Visual truth: mocks/3d-strata-semiotics-options.html
 * (shelves · rails · true solids).
 */

export type SolidId = "sphere" | "cube" | "cylinder" | "octa" | "icosa" | "tetra";

const GEOMETRY: Readonly<Record<SolidId, () => THREE.BufferGeometry>> = {
  sphere: () => new THREE.SphereGeometry(6, 24, 16),
  cube: () => new THREE.BoxGeometry(7.5, 7.5, 7.5),
  cylinder: () => new THREE.CylinderGeometry(5.5, 5.5, 8, 22),
  octa: () => new THREE.OctahedronGeometry(7),
  icosa: () => new THREE.IcosahedronGeometry(7),
  tetra: () => new THREE.TetrahedronGeometry(7),
};

// Geometries are immutable here — share one instance per solid across meshes.
const geometryCache = new Map<SolidId, THREE.BufferGeometry>();
function geometryFor(solid: SolidId): THREE.BufferGeometry {
  const cached = geometryCache.get(solid);
  if (cached !== undefined) return cached;
  const geometry = GEOMETRY[solid]();
  geometryCache.set(solid, geometry);
  return geometry;
}

// ponytail: single uniform default, not a copy of the seed's 17-kind map —
// `solid` is required in KindSchema so this only fires for a stale-seeded DB
// whose live rows predate `solid` (the explore response isn't zod-parsed at
// runtime). Restore a per-kind map only if uniform cubes prove worse there.
const DEFAULT_SOLID: SolidId = "cube";

/** The kind's declared solid when valid, else a uniform default. */
export function solidFor(meta?: Readonly<{ solid?: string }>): SolidId {
  const declared = meta?.solid;
  if (declared !== undefined && declared in GEOMETRY) return declared as SolidId;
  return DEFAULT_SOLID;
}

const FALLBACK_COLOR = "#8a95a8";
const BASE_OPACITY = 0.95;
const DIM_OPACITY = 0.12;
const DOMAIN_SCALE = 1.45;
const SELECTED_SCALE = 1.8;

/**
 * A text sprite, or null where no 2D canvas exists (node, jsdom) — label loss
 * is cosmetic there, the scene itself never renders without WebGL anyway.
 */
function makeLabel(text: string, color: string, height: number): SpriteText | null {
  try {
    const sprite = new SpriteText(text, height, color);
    sprite.material.depthWrite = false;
    return sprite;
  } catch {
    return null;
  }
}

function disposeSprite(sprite: THREE.Sprite): void {
  sprite.material.map?.dispose();
  sprite.material.dispose();
}

// Materials vary only by (color, dimmed) — share one per pair across meshes,
// like the geometry cache; selection re-pushes graphData, so per-call
// allocation leaked a material per node per click.
const materialCache = new Map<string, THREE.MeshLambertMaterial>();
function materialFor(color: string, dimmed: boolean): THREE.MeshLambertMaterial {
  const key = `${color}|${String(dimmed)}`;
  const cached = materialCache.get(key);
  if (cached !== undefined) return cached;
  const material = new THREE.MeshLambertMaterial({
    color,
    transparent: true,
    opacity: dimmed ? DIM_OPACITY : BASE_OPACITY,
  });
  materialCache.set(key, material);
  return material;
}

// One selection label exists at a time — one persistent SpriteText whose
// `text` setter redraws its own canvas texture in place. Never disposed on
// selection change: the old mesh it hangs off can still be in the scene until
// the graphData re-push swaps it out, and rendering a disposed material
// crashes. Detach-and-reparent instead; disposal happens in
// disposeSolidCaches() on unmount.
let selectionLabel: SpriteText | null = null;
function selectionLabelFor(text: string): SpriteText | null {
  selectionLabel ??= makeLabel(text, "#E6EAF2", 5);
  if (selectionLabel === null) return null;
  if (selectionLabel.text !== text) selectionLabel.text = text;
  selectionLabel.parent?.remove(selectionLabel);
  return selectionLabel;
}

/**
 * Frees the module-level shared resources — the material cache and the
 * selection label. Call when the (single) Graph3D instance unmounts; the
 * geometry cache is tiny and rebuild-safe, so it stays.
 */
export function disposeSolidCaches(): void {
  if (selectionLabel !== null) {
    selectionLabel.parent?.remove(selectionLabel);
    disposeSprite(selectionLabel);
    selectionLabel = null;
  }
  for (const material of materialCache.values()) material.dispose();
  materialCache.clear();
}

/** One node as a semiotic solid in the kind's colour; the selection keeps a label. */
export function solidNodeObject(args: {
  kind: string;
  name: string;
  meta?: KindMeta;
  dimmed: boolean;
  selected: boolean;
}): THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> {
  const mesh = new THREE.Mesh(
    geometryFor(solidFor(args.meta)),
    materialFor(args.meta?.color ?? FALLBACK_COLOR, args.dimmed),
  );
  let scale = 1;
  if (args.kind === "domain") scale = DOMAIN_SCALE;
  if (args.selected) scale = SELECTED_SCALE;
  mesh.scale.setScalar(scale);
  if (args.selected) {
    const label = selectionLabelFor(args.name);
    if (label !== null) {
      label.position.y = 10;
      mesh.add(label);
    }
  }
  return mesh;
}

/* ---- kind-shelf overlay (rails treatment) ---- */

const RAIL_W = 640;
const RAIL_D = 250;
const RAIL_OPACITY = 0.3;

function railOutline(color: string): THREE.Line {
  const half = { w: RAIL_W / 2, d: RAIL_D / 2 };
  const points = [
    new THREE.Vector3(-half.w, 0, -half.d),
    new THREE.Vector3(half.w, 0, -half.d),
    new THREE.Vector3(half.w, 0, half.d),
    new THREE.Vector3(-half.w, 0, half.d),
    new THREE.Vector3(-half.w, 0, -half.d),
  ];
  return new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: RAIL_OPACITY,
      depthWrite: false,
    }),
  );
}

/**
 * The rails overlay: one rectangle outline per kind at its shelf y in the
 * kind's colour, a kind label riding the right edge, and an uppercase stratum
 * label at the upper-left of each band. No filled planes, no grids.
 * `resolveColor` turns CSS `var(...)` tokens (stratum hues) into real colours.
 */
export function buildShelfOverlay(args: {
  kinds: Readonly<Record<string, KindMeta>>;
  strata: Readonly<Record<string, StratumMeta>>;
  resolveColor?: (color: string) => string;
}): THREE.Group {
  const resolve = args.resolveColor ?? ((color: string): string => color);
  const overlay = new THREE.Group();
  const shelves = kindShelves(args.kinds);
  for (const shelf of shelves) {
    const meta = args.kinds[shelf.kind];
    const color = resolve(meta.color);
    const group = new THREE.Group();
    group.position.y = shelf.y;
    group.add(railOutline(color));
    const label = makeLabel(meta.label, color, 8);
    if (label !== null) {
      label.position.set(RAIL_W / 2 + 10 + label.scale.x / 2 + 6, 2, 0);
      group.add(label);
    }
    overlay.add(group);
  }
  for (const [sid, stratum] of Object.entries(args.strata)) {
    const span = (shelves.filter((s) => s.stratum === sid).length - 1) * SHELF_GAP;
    const label = makeLabel(stratum.label.toUpperCase(), resolve(stratum.color), 12);
    if (label !== null) {
      label.position.set(
        -(RAIL_W / 2 + 30) - label.scale.x / 2 - 6,
        (SHELF_CENTER_Y.get(sid) ?? 0) + span / 2 + 20,
        0,
      );
      overlay.add(label);
    }
  }
  return overlay;
}

/**
 * Frees the overlay's GPU resources — rail line geometries/materials are
 * per-rail (not shared), and each SpriteText owns a material + canvas texture.
 * Used on every overlay rebuild and on unmount (`_destructor` only cleans the
 * renderer).
 */
export function disposeShelfOverlay(overlay: THREE.Group): void {
  overlay.parent?.remove(overlay);
  overlay.traverse((obj) => {
    if (obj instanceof THREE.Line) {
      const line = obj as THREE.Line<THREE.BufferGeometry, THREE.Material>;
      line.geometry.dispose();
      line.material.dispose();
    } else if (obj instanceof THREE.Sprite) {
      disposeSprite(obj as THREE.Sprite);
    }
  });
}
