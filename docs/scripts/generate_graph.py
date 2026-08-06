#!/usr/bin/env python3
"""Generate an RDF graph from this OKF knowledge bundle.

The bundle is a directory of Markdown files with YAML frontmatter (Open Knowledge
Format, https://okf.md/). This script compiles that frontmatter — plus the
`[[wikilinks]]` in each body — into RDF triples, serialised as deterministic Turtle.

It is the docs-side twin of the product's own wiki->triples compiler described in
`.SPEC.md` sections 5-6: same mapping, same predicates, so the way our documentation
becomes a graph is the way a customer's wiki becomes a graph.

Mapping (OKF frontmatter -> RDF)
    page                    -> subject IRI  <base><relative path, no .md>
    type:                   -> rdf:type      weave:<Type>
    title:                  -> dcterms:title
    description:            -> dcterms:description
    resource: / about:      -> schema:about  <entity IRI>   (the bundle->ontology bridge)
    tags: [..]              -> dcat:keyword
    timestamp:              -> dcterms:modified
    any other list/scalar   -> weave:<key>   (typed predicate; [[Link]] values resolve
                               to page IRIs, everything else stays a literal)
    [[wikilink]] in body    -> dcterms:references  (untyped by design: semantics live in
                               frontmatter, prose links are just references)

Unknown frontmatter keys are preserved, never rejected — an OKF requirement.

Usage:
    python3 scripts/generate_graph.py                  # Turtle to stdout
    python3 scripts/generate_graph.py -o graph.ttl     # Turtle to a file
    python3 scripts/generate_graph.py --stats          # triple/page counts to stderr
    python3 scripts/generate_graph.py --selftest       # run the built-in checks

Requires PyYAML (`pip install pyyaml`); everything else is stdlib.
"""

from __future__ import annotations

import argparse
import pathlib
import re
import sys

import yaml

BASE = "https://weave.dev/docs/"
PREFIXES = {
    "weave": "https://weave.io/ontology/",
    "dcterms": "http://purl.org/dc/terms/",
    "schema": "https://schema.org/",
    "dcat": "http://www.w3.org/ns/dcat#",
    "rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
}

# Frontmatter keys with a fixed meaning; everything else becomes weave:<key>.
RESERVED = {"type", "title", "description", "resource", "about", "tags", "timestamp"}

FRONTMATTER_RE = re.compile(r"\A---\r?\n(.*?)\r?\n---\r?\n?", re.DOTALL)
WIKILINK_RE = re.compile(r"\[\[([^\]|#]+?)(?:[|#][^\]]*)?\]\]")


def split_frontmatter(text: str, source: str = "<string>") -> tuple[dict, str]:
    """Return (frontmatter dict, body). Missing frontmatter -> ({}, text).

    Malformed YAML warns on stderr rather than failing silently: a page whose
    frontmatter does not parse contributes no triples, and silently dropping it is
    how a bundle rots without anyone noticing.
    """
    match = FRONTMATTER_RE.match(text)
    if not match:
        return {}, text
    try:
        data = yaml.safe_load(match.group(1)) or {}
    except yaml.YAMLError as exc:
        first_line = str(exc).split("\n")[0]
        print(f"warning: {source}: unparseable frontmatter, page skipped ({first_line})",
              file=sys.stderr)
        return {}, text[match.end():]
    if not isinstance(data, dict):
        print(f"warning: {source}: frontmatter is not a mapping, page skipped", file=sys.stderr)
        return {}, text[match.end():]
    return data, text[match.end():]


def slug(value: str) -> str:
    """Normalise a wikilink target or path fragment into an IRI-safe slug."""
    value = value.strip().removesuffix(".md")
    value = re.sub(r"[^\w/\-. ]+", "", value)
    return re.sub(r"[\s_]+", "-", value).strip("-/").lower()


def esc_iri(iri: str) -> str:
    for bad, good in (("\\", "%5C"), (">", "%3E"), ("<", "%3C"), (" ", "%20"), ('"', "%22")):
        iri = iri.replace(bad, good)
    return f"<{iri}>"


def esc_literal(value) -> str:
    text = str(value)
    for bad, good in (("\\", "\\\\"), ('"', '\\"'), ("\n", "\\n"), ("\r", "\\r"), ("\t", "\\t")):
        text = text.replace(bad, good)
    return f'"{text}"'


def page_iri(rel: str) -> str:
    return BASE + slug(rel)


def curie(prefix: str, term: str) -> str:
    """A prefixed name, falling back to a full IRI when the local part isn't safe."""
    safe = re.sub(r"[^\w\-]", "-", str(term)).strip("-")
    if not safe or safe[0].isdigit():
        safe = f"x{safe}"
    return f"{prefix}:{safe}"


def wikilink_target(raw: str, pages: set[str]) -> str | None:
    """Resolve `[[Some Page]]` to a page IRI, matching on slug or basename."""
    want = slug(raw)
    if want in pages:
        return BASE + want
    for known in pages:
        if known.rsplit("/", 1)[-1] == want.rsplit("/", 1)[-1]:
            return BASE + known
    return None


def value_to_node(value, pages: set[str]) -> str:
    """A frontmatter value becomes a page IRI if it's a wikilink, else a literal."""
    if isinstance(value, str):
        link = WIKILINK_RE.fullmatch(value.strip())
        if link:
            target = wikilink_target(link.group(1), pages)
            return esc_iri(target) if target else esc_literal(link.group(1))
    return esc_literal(value)


def collect(root: pathlib.Path) -> list[tuple[str, dict, str]]:
    """Every .md file in the bundle, as (relative path, frontmatter, body)."""
    out = []
    for path in sorted(root.rglob("*.md")):
        rel = path.relative_to(root).as_posix()
        front, body = split_frontmatter(path.read_text(encoding="utf-8"), rel)
        out.append((rel, front, body))
    return out


def build_triples(root: pathlib.Path) -> list[tuple[str, str, str]]:
    docs = collect(root)
    pages = {slug(rel) for rel, _, _ in docs}
    triples: set[tuple[str, str, str]] = set()

    for rel, front, body in docs:
        subject = esc_iri(page_iri(rel))

        if front.get("type"):
            triples.add((subject, "rdf:type", curie("weave", front["type"])))
        if front.get("title"):
            triples.add((subject, "dcterms:title", esc_literal(front["title"])))
        if front.get("description"):
            triples.add((subject, "dcterms:description", esc_literal(front["description"])))
        if front.get("timestamp"):
            triples.add((subject, "dcterms:modified", esc_literal(front["timestamp"])))

        # resource/about: the bridge from a doc page to an ontology entity IRI.
        for key in ("resource", "about"):
            if front.get(key):
                triples.add((subject, "schema:about", esc_iri(str(front[key]))))

        for tag in front.get("tags") or []:
            triples.add((subject, "dcat:keyword", esc_literal(tag)))

        # Unknown keys are preserved as typed predicates rather than dropped (OKF rule).
        for key, value in front.items():
            if key in RESERVED:
                continue
            for item in (value if isinstance(value, list) else [value]):
                if item is not None:
                    triples.add((subject, curie("weave", key), value_to_node(item, pages)))

        for raw in WIKILINK_RE.findall(body):
            target = wikilink_target(raw, pages)
            if target:
                triples.add((subject, "dcterms:references", esc_iri(target)))

    return sorted(triples)


def to_turtle(triples: list[tuple[str, str, str]]) -> str:
    lines = [f"@prefix {p}: <{iri}> ." for p, iri in sorted(PREFIXES.items())]
    lines.append("")
    lines.extend(f"{s} {p} {o} ." for s, p, o in triples)
    return "\n".join(lines) + "\n"


def selftest() -> None:
    """Checks on the parts that can silently corrupt output: parsing and escaping."""
    front, body = split_frontmatter('---\ntype: Guide\ntags: [a]\n---\nBody [[Other]] here\n')
    assert front == {"type": "Guide", "tags": ["a"]}, front
    assert body.strip() == "Body [[Other]] here", body
    assert split_frontmatter("no frontmatter") == ({}, "no frontmatter")
    assert split_frontmatter("---\n: : bad yaml :\n---\nx")[0] == {}  # warns, does not raise
    assert split_frontmatter("---\n- a\n- b\n---\nx")[0] == {}  # non-mapping frontmatter

    assert slug("Some Page.md") == "some-page"
    assert slug("orientation/What Is Weave.md") == "orientation/what-is-weave"

    assert esc_literal('say "hi"\nbye') == '"say \\"hi\\"\\nbye"'
    assert esc_iri("a b") == "<a%20b>"
    assert curie("weave", "9lives") == "weave:x9lives"
    assert curie("weave", "Data Model") == "weave:Data-Model"

    assert WIKILINK_RE.findall("[[A]] and [[b/c|label]] and [[D#sec]]") == ["A", "b/c", "D"]
    assert wikilink_target("Other", {"dir/other"}) == BASE + "dir/other"
    assert wikilink_target("nope", {"dir/other"}) is None

    # A wikilink-valued frontmatter entry must resolve to an IRI, not a literal.
    assert value_to_node("[[Other]]", {"other"}) == esc_iri(BASE + "other")
    assert value_to_node("plain", {"other"}) == '"plain"'
    print("selftest OK", file=sys.stderr)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("bundle", nargs="?", default=None,
                        help="bundle root (default: the directory above this script)")
    parser.add_argument("-o", "--output", help="write Turtle here instead of stdout")
    parser.add_argument("--stats", action="store_true", help="print counts to stderr")
    parser.add_argument("--selftest", action="store_true", help="run built-in checks and exit")
    args = parser.parse_args()

    if args.selftest:
        selftest()
        return 0

    root = pathlib.Path(args.bundle) if args.bundle else pathlib.Path(__file__).resolve().parent.parent
    if not root.is_dir():
        print(f"error: bundle root not found: {root}", file=sys.stderr)
        return 1

    triples = build_triples(root)
    turtle = to_turtle(triples)

    if args.output:
        pathlib.Path(args.output).write_text(turtle, encoding="utf-8")
    else:
        sys.stdout.write(turtle)

    if args.stats:
        pages = len(list(root.rglob("*.md")))
        print(f"{pages} pages -> {len(triples)} triples", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
