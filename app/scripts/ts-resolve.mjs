/**
 * Lets a plain `node` script import the TypeScript modules under src/.
 *
 * Node 24 strips types on its own, so the only thing missing is TypeScript's
 * extensionless import style: `src/lib/db/quads.ts` imports `"./page"`, which bare
 * Node ESM refuses to resolve. This retries such a specifier with `.ts` appended and
 * otherwise gets out of the way.
 *
 * It exists so `scripts/seed.mjs` can call the REAL `src/lib/db/` helpers rather than
 * a second copy of them — the seed must write `change_log` exactly the way the app
 * does, and the only way to guarantee that is to run the same code.
 *
 * ponytail: `node:module`'s own hook API, not a bundler or a TS runner. Ceiling: it
 * only handles the relative-extensionless case, so tsconfig `paths` aliases would
 * not resolve. Upgrade path if a script ever needs those: point the same scripts at
 * `vite-node` (vite is already a devDependency) and delete this file.
 */
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) {
      try {
        return nextResolve(`${specifier}.ts`, context);
      } catch {
        // Not a TypeScript module — fall through to the normal resolution below,
        // so the caller sees Node's own error rather than ours.
      }
    }
    return nextResolve(specifier, context);
  },
});
