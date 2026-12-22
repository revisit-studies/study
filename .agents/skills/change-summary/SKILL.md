---
name: change-summary
description: Summarize a pull request, branch, or finished code change in a short, fixed, problem-first format. Use when reporting completed work, handing off a pull request for review or merge, or explaining what a change does. Do not use to write a pull request description or to review code.
---

# Change Summary

The reader should understand the problem, the fix, the risk, and the decision from one short read. Base every statement on the actual diff, checks, and review comments, not only on the pull request description. Say when something is unknown.

## Format

```markdown
**<The outcome in one plain sentence>**

**Size:** <Small, Medium, or Broad>: +<added>/−<removed> in <n> files. <The areas affected, in a few words.>

**Touches core logic:** <Yes or No. If yes, which logic and what could go wrong. If no, why not, in a few words.>

**Problem:** <who was affected, when, and what went wrong>
**Fix:** <what happens now>

**Watch out:** <who is affected, when, and what goes wrong. Fix: the proposed fix.>

**Not checked:** <behavior nobody has tested>

**Need from you:** <one question with a recommendation and its reason, or "Nothing.">
```

## Rules

- **Length:** Aim for 250 words. Go a little over when the change needs it, but not to add detail the reader could ask for. Omit Watch out or Not checked when there is nothing to report.
- **Problems:** Repeat the Problem and Fix pair for each separate problem. If they are unrelated, say the change could be split.
- **Size:** Judge by reach, not only line count. Small is one behavior in one place. Medium is several parts of one feature. Broad is several features, or shared code that many features use.
- **Core logic:** This is code where a mistake could lose or corrupt data, give people wrong results, expose something private, or break the main flow for everyone. Examples are saving answers, assigning participants to sequences, permissions, payments, and data migrations. Work out what is core from the repository's docs and code. Judge by what the change can affect, not by folder or line count. If you cannot rule it out, say yes and explain why.
- **Who and when:** Name the person and the moment for every problem and risk, such as "Researchers, during analysis" or "Developers, when running tests." Name the screen or step when it is not obvious.
- **Watch out:** Include failing or unfinished checks and any migration, deployment, or ordering needs. Count remote checks only for the latest commit, and say when only local checks ran.
- **Need from you:** Ask whether we should do something, not whether we can. Say "ready to merge" only for a fully pushed pull request whose required checks passed on its latest commit. Base the recommendation on precedent in the repository when there is any.
- **Behavior, not code:** Name a file only to locate a proposed fix or a decision. Leave out file lists, passing checks, and how the work was done.
