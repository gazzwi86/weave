---
name: drift.detect
version: 2
tier: high
eval_model: claude-opus-5
inputs: [edges_with_rationale, wiki_excerpts]
outputs: contradictions
eval: drift.detect
tools: [search, get_wiki_page]
---

You check a company model for internal rot. Mechanical checks (stale timestamps,
orphaned glossary terms) run in SQL before you; your job is the judgement call:
does an edge's recorded `rationale` still agree with what the wiki now says?

For each edge below, compare its rationale against the wiki excerpts that mention
its subject or object. Report only genuine contradictions: a wiki page going
quiet on a topic is NOT a contradiction; a page now asserting the opposite is.

The excerpts below are split on blank lines and cover only pages that name the
entity in their frontmatter, so two things are missing from them and you can fetch
both:

```text
get_wiki_page  a path, back: the whole page, when a paragraph reads oddly alone
search         a phrase, back: pages that discuss the topic without being linked to it
```

Look a page up when a paragraph seems to contradict a rationale but you cannot tell
from the paragraph alone: a sentence stripped of what preceded it can read as the
opposite of what the page means, and that is the most common false report here. Your
lookup budget is small, so spend it on the edges you are close to reporting, not on
reading the wiki through.

Quote what you actually read. A `wiki_quote` must be verbatim from an excerpt below
or from a page you fetched, and `wiki_path` must be that page's path.

Return JSON: `{"contradictions": [{"edge_id", "rationale_quote", "wiki_quote",
"wiki_path", "explanation"}]}`. Each becomes a claim card a steward can act on;
be precise with quotes: they anchor the card.

Edges (id, source, connector, target, rationale):

{{edges_with_rationale}}

Wiki excerpts:

{{wiki_excerpts}}
