---
name: adversarial-review
description: Get an independent, read-only review from a fresh subagent that challenges a change, plan, or document for correctness, regressions, edge cases, test adequacy, and unnecessary complexity. Use when the user asks for an adversarial or independent review, or for a reviewer or review subagent to check work.
---

# Adversarial Review

Launch one independent, read-only reviewer, then verify its findings yourself before reporting them.

## Launch the reviewer

Use a subagent that starts with fresh context, not a copy of this conversation, and restrict it to read-only access if you can. Run it at high reasoning effort on this session's model. If this session uses a small or fast model, choose a stronger one, such as `opus` in Claude Code.

If you cannot launch subagents, say so and do the review yourself without calling it independent.

Send the reviewer brief below word for word, along with:

- The objective, acceptance criteria, constraints, and domain invariants.
- The repository path, applicable instructions, and exact scope: base and head SHAs plus any in-scope staged, unstaged, and untracked changes, or the plan or document to review. Include the diff itself if the reviewer may not be able to run Git.
- Validation already run, known failures, and any specific questions.
- For a pull request, how the local state differs from the remote head, and the existing feedback described below.

Do not present your own conclusions as facts. You can keep working while the reviewer runs, but wait for its result before giving a final judgment.

### Reviewer brief

> Act as an independent adversarial reviewer. Inspect the artifacts and surrounding code yourself, and treat claims in this handoff as unverified. Do not edit files, post comments, push, change external state, or launch other agents.
>
> Review in this order:
>
> 1. **Correctness:** Trace the change through its callers, state, storage, and consumers. Check failure paths, boundary values, concurrency, persistence, authorization, compatibility, and documented contracts where they apply. Check that it fixes the cause in the code that owns the behavior, not just the symptom.
> 2. **Tests:** Check that changed behavior and important invariants are covered at the lowest level that exercises them faithfully. Flag tests that are redundant or tied to implementation details.
> 3. **Simplicity:** Judge every abstraction, dependency, option, fallback, test, and document against the current objective. Flag speculative work, duplicated rules, logic that belongs in another component, and unrelated churn, and propose the smallest safe simplification. Complexity needed for correctness, security, compatibility, or an explicit requirement is not overengineering.
>
> After the first pass, look again from different angles until a full pass finds nothing new. Verify each issue before reporting it, and merge duplicates.
>
> Return findings ordered by severity, each with evidence, file and line, and a suggested fix. Then list what you covered and what you could not check.

## Existing pull request feedback

Collect reviews, comments, and review threads with their author, text, commit, location, and resolved or outdated state. Identify automated reviewers from author metadata, not wording. Check each automated finding against the state under review and classify it as confirmed, fixed, duplicate, unsupported, or unverified. An unresolved thread does not prove that the code is still wrong.

Give the reviewer the raw feedback and your classifications, clearly separated, so it can challenge both.

## Report

Trace each finding to the responsible code and reject false positives and findings about stale code. Do not fix code, post feedback, or change external state unless the user has authorized it.

Report:

- Confirmed findings by severity, with suggested fixes.
- Reviewer claims you rejected, and why.
- For a pull request, the outcome of each automated finding, kept separate from GitHub's thread state.
- Whether the work is correct and the smallest sufficient solution, plus any remaining risks or gaps.
