---
name: write-pull-request
description: Draft or revise a pull request title and description that a busy reviewer can understand in one short read, grounded in the actual diff and using a fixed problem-first format. Use when asked to write, create, or update a pull request or its description. Do not use for reviewing someone else's code.
---

# Write Pull Request

Write as the engineer responsible for the change. The reviewer should understand the problem, the fix, the risk, and the decision from one short read.

## Ground the draft

- Read the repository instructions and pull request conventions.
- Compare the exact head with the intended base, and trace the changed behavior through code, tests, configuration, and migrations. Describe the final result, not abandoned attempts.
- For an existing pull request, refresh its head, base, title, body, and checks first.
- Separate what passed locally, what passed remotely, what is pending, and what was not run. A test's existence does not mean it passed.
- Do not invent motivation, tradeoffs, issue links, or validation. Say when something is unknown.

Draft locally unless the user has authorized creating or updating the pull request. Open new ones as drafts unless asked otherwise. When updating, preserve unrelated metadata. After creating or updating, read back the result.

## Title

Follow the repository's convention. Otherwise, use a concise imperative title that names the outcome, without a ticket prefix.

## Description

Use this format in order:

```markdown
**<The outcome in one plain sentence>**

**Size:** <Small, Medium, or Broad>: +<added>/−<removed> in <n> files. <The areas affected, in a few words.>

**Touches core logic:** <Yes or No. If yes, which logic and what could go wrong. If no, why not, in a few words.>

**Problem:** <who was affected, when, and what went wrong>
**Fix:** <what happens now>

**Watch out:** <who is affected, when, and what goes wrong. Fix: the proposed fix.>

**Not checked:** <behavior nobody has tested>

**Need from you:** <one question with a recommendation and its reason, or "Nothing, ready to merge.">
```

- **Length:** Aim for 200 words. Go a little over when the change needs it, but not to add detail the reviewer could ask for. Omit Watch out or Not checked when there is nothing to report.
- **Problems:** Repeat the Problem and Fix pair for each separate problem. If they are unrelated, say the change could be split.
- **Size:** Judge by reach, not only line count. Small is one behavior in one place. Medium is several parts of one feature. Broad is several features, or shared code that many features use.
- **Core logic:** This is code where a mistake could lose or corrupt data, give people wrong results, expose something private, or break the main flow for everyone. Examples are saving answers, assigning participants to sequences, permissions, payments, and data migrations. Work out what is core from the repository's docs and code. Judge by what the change can affect, not by folder or line count. If you cannot rule it out, say yes and explain why.
- **Who and when:** Name the person and the moment for every problem and risk, such as "Researchers, during analysis" or "Developers, when running tests." Name the screen or step when it is not obvious.
- **Watch out:** Include failing checks and any migration, deployment, or ordering needs.
- **Need from you:** Ask whether we should do something, not whether we can. Base the recommendation on precedent in the repository when there is any.
- **Leave out:** File lists, passing checks, and how the work was done. Link related issues on a final line.

## Style

- Be direct, specific, and candid about uncertainty. Use active voice and short paragraphs.
- Describe behavior, not code. Name a file only to locate a proposed fix or a decision.
- Match confidence to evidence: "The unit suite passed," not "This is fully tested."
- Avoid stock phrases such as "This PR aims to," "leverages," "seamless," "robust," and "comprehensive," along with decorative emoji and closing summaries.
- Do not refer to yourself as an assistant or describe how the text was written.

Use the shortest description that lets the reviewer make a decision.
