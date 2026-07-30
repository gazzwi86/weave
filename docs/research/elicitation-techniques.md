# Elicitation techniques — research pass (backlog stubs)

.SPEC.md §10 ships five interview techniques as Skills (laddering, teach-back,
critical incident, card sort / repertory grid, an MCQ-from-seed walkthrough).
This is the decided research pass beyond those five: candidates from the
requirements-engineering and knowledge-acquisition literature, recorded as
backlog stubs. No implementation — each is a name, what it is, why it would
fit ontology elicitation on top of the P5 session engine
(`src/lib/interviews/engine.ts`), and a source.

## 1. Contextual inquiry

A field-observation interview conducted at the point of work rather than in
recall — the interviewer watches the SME do the task and asks about each step
as it happens ("master/apprentice" framing), rather than asking them to
describe it from memory afterwards. It would fit a text-chat session as a
structured variant of walkthrough: instead of "tell me about a recent
instance," the technique skeleton asks the SME to narrate live, one action at
a time, closing the gap contextual-inquiry research shows between what people
say they do and what they actually do.
Source: Beyer, H. & Holtzblatt, K. (1998). *Contextual Design: Defining
Customer-Centered Systems.* Morgan Kaufmann.

## 2. Concept mapping

The SME builds a labelled node-and-link diagram of a domain live with the
interviewer, naming concepts and the relationships between them before any
sentence-level claims are drawn out. For an ontology tool this is the most
direct fit of any technique on this list — the artifact IS a proto-graph, and
claims could be distilled straight from the map's edges instead of from prose.
The obstacle is the medium: this needs a shared canvas, not a chat transcript,
so it is a bigger lift than a prompt-only Skill.
Source: Novak, J.D. & Cañas, A.J. (2008). *The Theory Underlying Concept Maps
and How to Construct and Use Them.* IHMC CmapTools Technical Report.

## 3. Cognitive walkthrough (task-based)

The interviewer and SME step through a specific task together, and at each
step the interviewer asks the classic four cognitive-walkthrough questions
(will the user try to achieve the right effect, will they notice the correct
action is available, will they associate it with the effect, will they see
progress) reframed for *domain* knowledge rather than *interface* usability —
what decision gets made here, what tells the SME it's the right one, what
would go wrong if they didn't know it. Good fit for process/procedure topics
where critical incident is too rare-event-focused and laddering too abstract.
Source: Wharton, C., Rieman, J., Lewis, C., & Polson, P. (1994). *The
Cognitive Walkthrough Method.* In Usability Inspection Methods, Wiley.

## 4. Twenty questions / constrained guessing games

The AI narrows a concept's definition through a bounded sequence of yes/no or
multiple-choice questions until the boundary is sharp — a lighter-weight,
strictly-bounded cousin of the shipped MCQ walkthrough, useful specifically
for glossary/naming disputes where the goal is a crisp boundary rather than a
narrative. Cheap to prompt (a fixed question budget keeps it from feeling like
an interrogation) and cheap to evaluate (each question either narrows the
candidate set or it doesn't).
Source: Shadbolt, N. & Smart, P.R. (2015). *Knowledge Elicitation
Techniques and Knowledge Acquisition.* In Evaluation of Human Work (4th ed.),
CRC Press — the "twenty questions" family is catalogued there among the
structured KA methods.

## 5. Protocol analysis (think-aloud)

The SME performs or narrates a task while verbalising their reasoning in real
time — "I'm checking X because Y" — rather than answering questions about a
task after the fact. It surfaces tacit decision criteria that a retrospective
technique like critical incident can miss, because the SME reports the
reasoning as it happens rather than reconstructing (and rationalising) it
afterward. Fits text chat reasonably well as a "narrate while you decide"
prompt variant, with the same live-narration caveat as contextual inquiry.
Source: Ericsson, K.A. & Simon, H.A. (1993). *Protocol Analysis: Verbal
Reports as Data* (rev. ed.). MIT Press.

## 6. Repertory grid technique (elaborated)

Card sort is already shipped as an experimental technique; the repertory grid
is its more structured parent from personal construct psychology — the SME is
given triads of elements (e.g. three menu items, three suppliers) and asked
"which two are alike, and how does that differ from the third?", which
elicits the *bipolar construct* (the dimension of comparison itself, e.g.
"perishable vs. shelf-stable") rather than just a grouping. The constructs it
surfaces are exactly the kind of thing that resolves to ontology
properties/connectors rather than just kind membership. Worth a dedicated
Skill once card-sort's simpler grouping proves the checkpoint-claim pattern
works for this family.
Source: Kelly, G.A. (1955). *The Psychology of Personal Constructs.* Norton.
Gaines, B.R. & Shaw, M.L.G. (1993). *Knowledge Acquisition Tools Based on
Personal Construct Psychology.* The Knowledge Engineering Review, 8(1).

## 7. Boundary/edge-case probing (limiting cases)

Not a whole-session technique but a targeted probe style: the interviewer
takes a definition or rule the SME has just stated and pushes it to its
edges — "what if it's a Tuesday," "what if the batch is exactly at the
threshold" — to find where a stated rule actually breaks or has an
unstated exception. Requirements engineering treats edge-case elicitation as
a first-class technique because stated rules are reliably over-general;
mapped onto the session engine this reads as a probe variant layered onto
laddering or walkthrough rather than a fifth top-level technique — noted here
because it's the cheapest of the seven to add (a prompt addition, not a new
Skill) if a shipped technique's claims turn out to be too coarse.
Source: Sommerville, I. & Sawyer, P. (1997). *Requirements Engineering: A
Good Practice Guide.* Wiley — ch. 6 on elicitation techniques discusses
scenario/edge-case probing as a validation-oriented elicitation method.

## 8. Delphi (multi-round convergence)

Multiple SMEs answer the same question independently, then each sees an
anonymised summary of the others' answers and a prompt to revise or defend
their own — used to converge on a shared answer, or to surface and document a
genuine disagreement rather than let one loud SME's claim win by default. This
is the one technique on this list that does NOT fit the current session
engine's shape (one SME, one session, one proposal) without a real design —
it needs a round-coordination concept across *multiple* sessions that nothing
in `src/lib/store/interviews.ts` currently models. Recorded here as the
highest-value but highest-cost candidate; the old canned interviews UI had a
Delphi mock (now deleted per this task, since it described a
capability the shipped API doesn't have) — this stub is the honest
replacement for that idea until it's actually designed.
Source: Dalkey, N. & Helmer, O. (1963). *An Experimental Application of the
Delphi Method to the Use of Experts.* Management Science, 9(3).
