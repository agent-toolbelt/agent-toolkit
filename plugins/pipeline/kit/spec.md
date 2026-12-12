# The form of spec.md

The author writes `spec.md` in the folder of a lane, from the hand-over of the prep, the rulings of the lane and the
code at the base. The spec binds the plan and each task of the lane, and a ruling of the lane binds over the spec.

## The rules of the form

**Size.** The target is 40 KB or less as `wc -c` counts it. A spec says what the lane must deliver and why, and leaves
the how of each task to the plan. Plan text and copies of the code are the first cuts when a spec runs above the target.

**Sections.** The sections come in the order of the skeleton below. A section with nothing to say for the lane holds one
line that says so. A design part gets a numbered section of its own, so that the plan and a ruling can cite it as "spec
3.2".

**Code.** Cite code by symbol and by path, with no line numbers, because the lines move while the lane runs. An
interface that the spec fixes stands as code, and the rest of the design stands as prose.

**Tests.** Each test that the spec names passes the gate of `conventions:writing-tests`: it names the break that it
catches and the input that shows it.

**Cases.** Each case that the design handles (an error, a fallback, a refusal, a retry) passes the gate of
`conventions:justifying-handling`: the hand-over, a ruling or the code at the base shows who or what produces the case,
what it costs and that nothing covers it. A case that fails the gate gets no handling in the design. Where a reader
would look for it, one line under "Out of scope" names the case with the answer that failed.

**Decisions of the author.** One item per decision that the author took where the hand-over and the rulings left the
choice open, each with its reason. A decision that the owner must see before the plan builds on it ends with the mark
`FOR THE OWNER'S EYE`.

**Questions for the owner.** One numbered item per question, each with the line `Assumption:` and the answer that the
author works on until the owner rules. The spec reads as complete under its assumptions, so that the lane can go on
while a question waits.

**The end.** The two lists close the spec, and the line `SPEC COMPLETE` follows them as the last line of the file.

## The skeleton

```markdown
# Spec: <the change of the lane>

<One paragraph: what the lane delivers, for which register items by id, and which rulings bind it.>

## 1. Scope

<What the lane delivers.>

Out of scope:

- <A point that the lane leaves alone, with the register id when one holds it.>

## 2. The state at the base

<What the code does at the base, by symbol, as far as the change needs it.>

## 3. The design

### 3.1 <The first part>

<Its behavior, its interfaces, its records, and the errors and refusals that pass the gate of the cases.>

## 4. Verification

<The checks of the code repository that cover the change, and each test with its break and its input.>

## 5. Decisions of the author

- **<The subject>.** <The decision>, because <the reason>.
- **<The subject>.** <The decision>, because <the reason>. FOR THE OWNER'S EYE.

## 6. Questions for the owner

1. **<The subject>.** <The question>
   Assumption: <the answer that the author works on>.

SPEC COMPLETE
```
