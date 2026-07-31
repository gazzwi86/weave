#!/usr/bin/env node
/**
 * Prose lint — the mechanical half of docs/standards/prose-style.md.
 *
 * Node port of woosal1337's ste-lint.py (ASD-STE100 derived), extended with the
 * rule sets .SPEC.md §9 "Prose style" binds: Orwell (cut words, dead metaphors),
 * plain-language (doublets), AI-slop tells (vocabulary, phrases, antithesis,
 * openers), and glossary definition checks over the seed data.
 *
 * Tiers (classify() below): strict = every check + length caps; relaxed = word
 * and phrase lists + em dash + a longer sentence cap; exempt = not linted.
 * There is no inline ignore directive, by decision. Fenced code, inline code
 * and YAML frontmatter are never linted.
 *
 * Usage:
 *   node scripts/prose-lint.mjs              # whole corpus (git ls-files + seed JSON)
 *   node scripts/prose-lint.mjs FILE...      # specific files (repo-root-relative or absolute)
 *   node scripts/prose-lint.mjs --summary    # per-file counts only
 */
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// `import.meta.dirname` is undefined once this file is bundled (src/lib/prose
// imports `lintText`, and Turbopack's import.meta shim carries only `url`);
// path.resolve(undefined) then throws AT MODULE LOAD and takes the production
// build down with it. Bundled code runs from the app root, so cwd is the same
// answer there; the precise form still serves the CLI.
const APP = import.meta.dirname ? path.resolve(import.meta.dirname, "..") : process.cwd();
const ROOT = path.resolve(APP, "..");

// ── Rule tables ─────────────────────────────────────────────────────────────
// PHRASAL/BANNED/MARKETING/HEDGE and the base regexes are verbatim from
// ste-lint.py. CLICHE/DOUBLET/SLOP and the structural patterns are this
// repo's extensions (sources recorded in prose-style.md).

const PHRASAL = [
  "spin up",
  "spin down",
  "reach out",
  "dive into",
  "dives into",
  "diving into",
  "kick off",
  "kicks off",
  "roll out",
  "rolls out",
  "tear down",
  "ramp up",
  "circle back",
  "drill down",
  "spun up",
  "reaching out",
];

const BANNED = [
  "commence",
  "commences",
  "initiate",
  "initiates",
  "originate",
  "utilize",
  "utilizes",
  "utilizing",
  "utilization",
  "leverage",
  "leverages",
  "leveraging",
  "facilitate",
  "facilitates",
  "prior to",
  "subsequent to",
  "demonstrate",
  "demonstrates",
  "additionally",
  "furthermore",
  "moreover",
  "comprehensive",
  "comprehensively",
  "aforementioned",
  "henceforth",
  "therein",
  "whilst",
  "amongst",
  "numerous",
  "myriad",
  "plethora",
  "in order to",
  "a variety of",
  "in the event that",
  "due to the fact that",
];

const MARKETING = [
  "seamless",
  "seamlessly",
  "robust",
  "powerful",
  "cutting-edge",
  "effortless",
  "effortlessly",
  "world-class",
  "next-generation",
  "revolutionary",
  "blazing",
  "lightning-fast",
  "elegant",
  "delightful",
  "turnkey",
  "best-in-class",
  "state-of-the-art",
  "game-changing",
  "first-class",
  "battle-tested",
  "enterprise-grade",
  "supercharge",
  "unlock",
  "unleash",
  "empower",
  "empowers",
];

const HEDGE = [
  "it is important to note",
  "it should be noted",
  "it is worth noting",
  "it's worth noting",
  "please note that",
  "as mentioned",
  "as noted above",
  "it goes without saying",
  "needless to say",
  "as we've seen",
];

const SLOP = [
  "delve",
  "delves",
  "delving",
  "delved",
  "tapestry",
  "testament to",
  "vibrant",
  "intricate",
  "intricacies",
  "pivotal",
  "garner",
  "garners",
  "garnered",
  "interplay",
  "bolster",
  "bolsters",
  "bolstered",
  "bolstering",
  "foster",
  "fosters",
  "fostering",
  "showcase",
  "showcases",
  "showcasing",
  "elevate",
  "elevates",
  "holistic",
  "synergy",
  "paradigm",
  "ever-evolving",
  "game changer",
  "game-changer",
  "treasure trove",
  "deep dive",
  "in the realm of",
  "navigate the complexities",
];

const CLICHE = [
  "low-hanging fruit",
  "move the needle",
  "at the end of the day",
  "boil the ocean",
  "silver bullet",
  "tip of the iceberg",
  "double-edged sword",
  "paradigm shift",
  "level playing field",
  "square the circle",
  "north star",
  "secret sauce",
  "table stakes",
];

const DOUBLET = [
  "each and every",
  "any and all",
  "first and foremost",
  "cease and desist",
  "null and void",
  "one and only",
  "various and sundry",
  "if and when",
  "unless and until",
];

const BE = "(?:am|is|are|was|were|be|been|being)";
const PP_IRREG =
  "(?:done|made|sent|read|built|kept|held|set|put|run|written|shown|given|" +
  "taken|found|got|gotten|seen|known|thrown|drawn)";

const RE = {
  // Deviation from source: `'s` only for known contraction stems, so
  // possessives ("the caller's token") do not fire.
  contraction:
    /\b\w+['’](?:t|re|ve|ll|d|m)\b|\b(?:it|that|there|here|what|who|let|she|he)['’]s\b/g,
  passive: new RegExp(`\\b${BE}\\s+(?:\\w+ed|${PP_IRREG})\\b`, "gi"),
  ingMainVerb: new RegExp(`\\b${BE}\\s+\\w+ing\\b`, "gi"),
  nominalLight:
    /\b(?:perform(?:s|ed)?|conduct(?:s|ed)?|carry out|carries out|make use of|makes use of)\b/gi,
  nominalOf: /\b\w{4,}(?:tion|ment|ance|ence)\s+of\b/gi,
  emDash: /[—–]/g,
  antithesis: /\bnot (?:just|only|merely)\b[^.\n]{0,60}\bbut\b/gi,
  slopOpener: /^(?:in conclusion|in summary|overall,)/i,
  semicolon: /;/g,
};

const listRegex = (words) =>
  new RegExp(
    `(?<![\\w-])(?:${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\w-])`,
    "gi",
  );

const LISTS = [
  ["phrasal_verb", listRegex(PHRASAL)],
  ["banned_word", listRegex(BANNED)],
  ["marketing", listRegex(MARKETING)],
  ["hedge", listRegex(HEDGE)],
  ["slop", listRegex(SLOP)],
  ["cliche", listRegex(CLICHE)],
  ["doublet", listRegex(DOUBLET)],
];

// ── Tier classification (paths repo-root-relative) ──────────────────────────
const EXEMPT = [
  /^\.think\.md$/,
  /^app\/\.think\.md$/,
  /^\.IDEAS\.md$/,
  /^\.LOOPS\.md$/,
  /^docs\/log\.md$/, // history: rewriting the record is worse than its prose
  // Eval case fixtures are captured DATA, not authored prose: an evidence pack
  // reproduces what renderPack() emits (`- ref — label: note`, evidence.ts), so
  // linting it would force the fixture to diverge from what the model really
  // sees and the case would stop testing production. Rubrics stay linted.
  /^app\/prompts\/evals\/cases\//,
  /^mockups\//,
  /^app\/docs-api\//,
  /^app\/storybook-static\//,
  /node_modules\//,
];
// Agent prompts stay relaxed until the agent phase re-runs their evals against
// a strict rewrite — .think.md "Prose-style build" thread.
const STRICT = [
  /^\.SPEC\.md$/,
  /^CLAUDE\.md$/,
  /(^|\/)AGENTS\.md$/,
  /(^|\/)CLAUDE\.md$/,
  /(^|\/)README[^/]*\.md$/,
  /^docs\/standards\//,
];

export function classify(rel) {
  if (EXEMPT.some((r) => r.test(rel))) return "exempt";
  if (STRICT.some((r) => r.test(rel))) return "strict";
  return "relaxed";
}

const MAX_WORDS = { strict: 25, relaxed: 32 };
const MAX_PARA_SENTENCES = 6;

// ── Markdown preprocessing (line-preserving) ────────────────────────────────
function stripMarkdown(text) {
  const lines = String(text ?? "").split("\n");
  const out = [];
  const isList = [];
  let inFence = false;
  let inFrontmatter = false;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    // Table rows count as list-like: cells get line checks, not the paragraph cap.
    isList.push(/^\s*(?:[-*+]|\d+\.)\s+/.test(line) || /^\s*\|.*\|\s*$/.test(line));
    if (i === 0 && line.trim() === "---") {
      inFrontmatter = true;
      out.push("");
      continue;
    }
    if (inFrontmatter) {
      if (line.trim() === "---") inFrontmatter = false;
      out.push("");
      continue;
    }
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      out.push("");
      continue;
    }
    if (inFence) {
      out.push("");
      continue;
    }
    line = line
      .replace(/`[^`]*`/g, "code")
      .replace(/\]\([^)\n]*\)/g, "]") // drop link/image targets
      .replace(/!\[[^[\]]*\]/g, "") // images: drop the alt text too
      .replace(/\[([^[\]]*)\]/g, "$1") // links: keep the text
      .replace(/^#+\s*/, "")
      .replace(/^\s*(?:[-*+]|\d+\.)\s+/, "")
      .replace(/\*\*|__|\*|_(?=\s|$)/g, "");
    out.push(line);
  }
  return { out, isList };
}

const countWords = (s) => (s.match(/[A-Za-z0-9][\w'’/-]*/g) ?? []).length;

// Split a line into sentence-ish units (table rows split per cell).
function sentencesOf(line) {
  const src = /^\s*\|.*\|\s*$/.test(line)
    ? line
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean)
    : [line];
  return src
    .flatMap((s) => s.split(/(?<=[.!?])\s+(?=["'(A-Z0-9])/))
    .filter((s) => s.trim());
}

// ── Core lint ───────────────────────────────────────────────────────────────
// Strict-only grammar rules as (regex, rule-name) pairs so checkLine stays flat.
const STRICT_RULES = [
  [RE.semicolon, "semicolon"],
  [RE.contraction, "contraction"],
  [RE.passive, "passive"],
  [RE.ingMainVerb, "ing_main_verb"],
  [RE.nominalLight, "nominalization"],
  [RE.nominalOf, "nominalization"],
];

function checkSentenceLengths(line, n, tier, add) {
  for (const s of sentencesOf(line)) {
    const w = countWords(s);
    if (w > MAX_WORDS[tier]) add(n, `long_sentence(>${MAX_WORDS[tier]}w)`, `${w}w: ${s}`);
  }
}

function checkLine(line, n, tier, add) {
  for (const [rule, re] of LISTS) for (const m of line.matchAll(re)) add(n, rule, m[0]);
  for (const m of line.matchAll(RE.emDash)) add(n, "em_dash", contextOf(line, m.index));
  if (RE.antithesis.test(line)) add(n, "antithesis", line);
  RE.antithesis.lastIndex = 0;
  if (RE.slopOpener.test(line.trim())) add(n, "slop_opener", line);
  checkSentenceLengths(line, n, tier, add);
  if (tier !== "strict") return;
  for (const [re, rule] of STRICT_RULES)
    for (const m of line.matchAll(re))
      add(n, rule, rule === "semicolon" ? contextOf(line, m.index) : m[0]);
}

export function lintText(text, tier, file) {
  const v = [];
  const add = (line, rule, excerpt) =>
    v.push({ file, line, rule, excerpt: excerpt.trim().slice(0, 90) });
  const { out: lines, isList } = stripMarkdown(text);

  let paraSentences = 0;
  let paraStart = 1;
  const endParagraph = (n) => {
    if (tier === "strict" && paraSentences > MAX_PARA_SENTENCES)
      add(
        paraStart,
        `long_paragraph(>${MAX_PARA_SENTENCES}s)`,
        `${paraSentences} sentences`,
      );
    paraSentences = 0;
    paraStart = n + 1;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const n = i + 1;
    // A list is not a paragraph: items get every line-level check, but list
    // length never trips the paragraph cap.
    if (!line.trim() || isList[i]) {
      endParagraph(n);
      if (line.trim()) checkLine(line, n, tier, add);
      continue;
    }
    // Count sentence terminators, not line fragments: hard-wrapped prose would
    // otherwise inflate the paragraph size by one per wrapped line.
    paraSentences += (line.match(/[.!?](?=[\s")]|$)/g) ?? []).length;
    checkLine(line, n, tier, add);
  }
  endParagraph(lines.length);
  return v;
}

const contextOf = (line, i) => line.slice(Math.max(0, i - 25), i + 25);

// ── Seed JSON prose (relaxed tier) + glossary definition checks ─────────────
function lintSeedJson() {
  const v = [];
  const termsPath = path.join(APP, "seed/data/terms.json");
  const wikiPath = path.join(APP, "seed/data/wiki.json");
  if (existsSync(termsPath)) {
    const terms = JSON.parse(readFileSync(termsPath, "utf8"));
    terms.forEach((t, i) => {
      const file = "app/seed/data/terms.json";
      const def = t.definition ?? "";
      if (!def.trim())
        v.push({ file, line: i + 1, rule: "empty_definition", excerpt: t.term });
      else if (def.toLowerCase().includes(String(t.term).toLowerCase()))
        v.push({
          file,
          line: i + 1,
          rule: "circular_definition",
          excerpt: `${t.term}: ${def.slice(0, 60)}`,
        });
      v.push(...lintText(def, "relaxed", `${file} (term "${t.term}")`));
    });
  }
  if (existsSync(wikiPath)) {
    const wiki = JSON.parse(readFileSync(wikiPath, "utf8"));
    for (const p of wiki.pages ?? [])
      v.push(
        ...lintText(p.body ?? "", "relaxed", `app/seed/data/wiki.json (page "${p.id}")`),
      );
  }
  return v;
}

// ── CLI ─────────────────────────────────────────────────────────────────────
function corpus() {
  /*
   * `--others --exclude-standard` alongside the tracked list, because a file
   * this misses is a file the gate silently blesses. A parallel agent writing
   * new prose gets a green run for markdown nobody has linted, and the gate
   * only goes red once someone else commits it. Ignored files stay ignored.
   */
  const r =
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- dev tooling, git comes from the dev's own PATH
    spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "*.md"], {
      cwd: ROOT,
      encoding: "utf8",
    });
  return [...new Set(r.stdout.split("\n").filter(Boolean))];
}

function collectViolations(files, wantSeed) {
  let all = [];
  for (const rel of files) {
    if (!rel.endsWith(".md")) continue;
    const tier = classify(rel);
    if (tier === "exempt") continue;
    const abs = path.join(ROOT, rel);
    if (!existsSync(abs)) continue;
    all = all.concat(lintText(readFileSync(abs, "utf8"), tier, rel));
  }
  return wantSeed ? all.concat(lintSeedJson()) : all;
}

function report(all, summary) {
  if (summary) {
    const byFile = new Map();
    for (const x of all) byFile.set(x.file, (byFile.get(x.file) ?? 0) + 1);
    for (const [f, n] of [...byFile.entries()].sort((a, b) => b[1] - a[1]))
      console.log(`${String(n).padStart(5)}  ${f}`);
    console.log(`total: ${all.length}`);
    return;
  }
  for (const x of all) console.log(`${x.file}:${x.line}: ${x.rule}: ${x.excerpt}`);
  if (all.length)
    console.error(
      `\nprose-lint: ${all.length} violation(s). Rules: docs/standards/prose-style.md`,
    );
}

function main() {
  const args = process.argv.slice(2);
  const summary = args.includes("--summary");
  const fileArgs = args.filter((a) => a !== "--summary");
  const isSeed = (f) => /app\/seed\/data\/(terms|wiki)\.json$/.test(f);

  const rels = fileArgs.map((f) => path.relative(ROOT, path.resolve(f)));
  const files = fileArgs.length ? rels.filter((f) => !isSeed(f)) : corpus();
  const wantSeed = fileArgs.length ? rels.some(isSeed) : true;

  const all = collectViolations(files, wantSeed);
  report(all, summary);
  process.exit(all.length ? 1 : 0);
}

// Run the CLI only when invoked directly — the agent-output validator
// (src/lib/prose/validate.ts) imports lintText from this file.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
