---
name: adversarial-review
description: Get independent, read-only reviews from two fresh subagents on different models that challenge a change, plan, or document for correctness, regressions, edge cases, test adequacy, and unnecessary complexity. Use when the user asks for an adversarial or independent review, or for reviewers or review subagents to check work.
---

# Adversarial Review

Launch two independent, read-only reviewers on different models, then verify and combine their findings yourself.

## Launch the reviewers

Run both in parallel at high reasoning effort:

- GPT-6.3 Astra (`gpt-6.3-astra`)
- Claude Opus 5.6 (`claude-opus-5-6`)

Launch each as a subagent with fresh context, not a copy of this conversation. Restrict it to read-only access unless that would leave it waiting for approvals, and make sure it can see any uncommitted changes in scope. Use your native subagent tool for a model it offers, and a cross-provider delegation tool, such as T3 Code's `delegate_task`, for the other. Request the exact version, because an alias such as `opus` can select an older one. If the native tool accepts only aliases, inherit the session's model when it is the right one, or delegate instead. If you can do neither, use the alias and report which version ran.

Skip a provider that the user or repository instructions do not allow. If only one of these models is available, run that reviewer alone. If neither is, run one reviewer on the strongest model you can launch. If you cannot launch subagents, do the review yourself without calling it independent. If a reviewer fails or returns nothing usable, retry it once, then continue without it. Always say which models ran and which did not.

Send both reviewers the same handoff, and do not show either one the other's findings. Include the reviewer brief below word for word, along with:

- The objective, acceptance criteria, constraints, and domain invariants.
- The repository path, applicable instructions, and exact scope: base and head SHAs plus any in-scope staged, unstaged, and untracked changes, or the plan or document to review. Include the diff itself if a reviewer may not be able to run Git.
- Validation already run, known failures, and any specific questions.
- For a pull request, how the local state differs from the remote head, and the existing feedback described below.

Do not present your own conclusions as facts. While the reviewers run, do not change anything under review. Wait for every running reviewer to finish or fail before giving a final judgment.

### Reviewer brief

> Act as an independent adversarial reviewer. Inspect the artifacts and surrounding code yourself, and treat claims in this handoff as unverified. Do not edit files, post comments, push, change external state, or launch other agents.
>
> Review in this order:
>
> 1. **Correctness:** Trace the change through its callers, state, storage, and consumers. Check failure paths, boundary values, concurrency, persistence, security, authorization, compatibility, and documented contracts where they apply. Check that it fixes the cause in the code that owns the behavior, not just the symptom.
> 2. **Tests:** Check that changed behavior and important invariants are covered at the lowest level that exercises them faithfully. Flag tests that are redundant or tied to implementation details.
> 3. **Simplicity:** Judge every abstraction, dependency, option, fallback, test, and document against the current objective. Flag speculative work, duplicated rules, logic that belongs in another component, and unrelated churn, and propose the smallest safe simplification. Complexity needed for correctness, security, compatibility, or an explicit requirement is not overengineering.
>
> After the first pass, look again from different angles until a full pass finds nothing new. Verify each issue before reporting it, and merge duplicates.
>
> Return findings ordered by severity, each with evidence, file and line, and a suggested fix. Then list what you covered and what you could not check.

## Existing pull request feedback

Collect reviews, comments, and review threads with their author, text, commit, location, and resolved or outdated state. Identify automated reviewers from author metadata, not wording. Check each automated finding against the state under review and classify it as confirmed, fixed, duplicate, unsupported, or unverified. An unresolved thread does not prove that the code is still wrong.

Give the reviewers the raw feedback and your classifications, clearly separated, so they can challenge both.

## Combine and report

Merge findings that share an underlying defect, and note which reviewer raised each one. Agreement is not proof, and a finding from only one reviewer deserves the same check. Settle conflicts from the code.

Trace each finding to the responsible code and reject false positives and findings about stale code. Do not fix code, post feedback, or change external state unless the user has authorized it.

Report:

- Confirmed findings by severity, with suggested fixes and who raised them.
- Reviewer claims you rejected, and why.
- For a pull request, the outcome of each automated finding, kept separate from GitHub's thread state.
- Whether the work is correct and the smallest sufficient solution, plus any remaining risks or gaps.
