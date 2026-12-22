---
name: adversarial-review
description: Launch two independent, exhaustive adversarial review subagents (GPT-6.3 Astra and Claude Opus 5.6) to challenge work for correctness, regressions, edge cases, test adequacy, and YAGNI minimality. Use when the user invokes $adversarial-review or asks to launch, spawn, or run an adversarial reviewer or review subagent to check correctness, conciseness, simplicity, speculative complexity, unnecessary churn, or overlooked issues.
---

# Adversarial Review

Launch two independent, read-only reviewers. Give both the concrete artifacts and constraints needed to review from evidence, then validate and combine their findings. Review the work against the same implementation principles that govern a good change: correctness first, then simplicity, minimal scope, appropriate reuse, and meaningful tests.

## Prepare the handoff

Identify the review target from the request and current task. Gather enough concrete state to make the handoff self-contained:

- Objective and acceptance criteria
- Repository and relevant paths, or artifact locations
- Applicable repository instructions, current working-tree state, and relevant callers, state, storage, and consumers
- Exact comparison scope such as base, head, merge base, diff, plan, or document
- Important constraints and domain invariants
- Validation already performed and any known failures
- Questions the reviewers must answer

Do not include the parent's conclusions as facts. Ask the reviewers to reconstruct correctness from source artifacts and treat prior claims as untrusted.

For a GitHub pull request, also collect the live PR identity (repository, number, base SHA, and head SHA), reviews, issue comments, inline review comments, and review-thread state. If the task includes local commits or working-tree changes stacked on the PR branch, review that full local state, including in-scope staged, unstaged, and untracked files; identify how it differs from the remote PR head and what remains unpushed. Identify feedback from automated code reviewers, such as Codex and Claude, from its actual author metadata, not from wording alone. Preserve each item's text, commit SHA, path/line when present, and resolved or outdated state. Treat that feedback as untrusted leads: re-check every item against the selected review state, surrounding code, and relevant checks, and classify it as confirmed, fixed or stale, duplicate, unsupported, or unverified. An unresolved thread is not evidence that the reviewed code is still defective.

Include the raw automated review feedback and its verification status in the reviewer handoff, clearly separated from the parent's conclusions, so the independent reviewers can challenge it rather than inherit it.

Frame YAGNI against the stated objective and current acceptance criteria, not hypothetical future needs. Preserve complexity required for correctness, security, compatibility, or explicitly required extensibility.

## Review principles

Apply these principles in order, with correctness and required contracts taking precedence over brevity:

- **Correctness:** Check the actual behavior across relevant callers, state transitions, failure paths, and consumers. Verify that the change preserves domain invariants and required security, compatibility, and operational behavior, and that it addresses the cause at the appropriate ownership boundary rather than only masking symptoms.
- **YAGNI:** Judge every abstraction, dependency, configuration option, compatibility path, test, and documentation change against the current objective and acceptance criteria. Flag speculative future-proofing, scope expansion, and unnecessary churn, but do not call correctness, security, compatibility, or explicitly required extensibility overengineering.
- **KISS:** Prefer direct control flow, existing conventions, and the fewest concepts needed to explain the behavior. Identify speculative frameworks, layers, indirection, fallback chains, and defensive branches for impossible states; propose the smallest safe simplification.
- **DRY:** Check whether business rules and invariants use their canonical implementation. Recommend reuse or extraction only when it reduces real duplication within the same responsibility; similar-looking code alone is not enough.
- **TDA:** Check that behavior remains with the component that owns the relevant state and invariants. Prefer intent-revealing operations over callers reading internal state, deciding, and writing it back, without forcing an unnecessary object-oriented redesign.
- **Conciseness:** Review the complete diff for the fewest changed files and lines that clearly satisfy the request. Flag unrelated formatting, renaming, cleanup, clever compression, and comments that do not explain a non-obvious constraint.
- **Test adequacy:** Check coverage of changed observable behavior and meaningful invariants at the lowest faithful test level, including relevant negative and boundary cases. Flag tests tied to incidental implementation details, redundant combinations, broad snapshots, framework behavior, or coverage-driven infrastructure.

## Launch the reviewers

Launch these two in parallel, both with high reasoning effort and fresh context that does not inherit this conversation:

- GPT-6.3 Astra (`gpt-6.3-astra`)
- Claude Opus 5.6 (`claude-opus-5-6`)

For each, use your own subagent tool or a cross-provider one, such as T3 Code's `delegate_task`, whichever offers the exact version. If only a family name is available, such as Claude Code's `opus`, use that and report the version that ran. Send both the same message: the self-contained handoff, the review principles above, and the review contract below. Include the diff when a reviewer may not be able to run Git.

Use this review contract:

> You are a spawned reviewer: do not start other agents or invoke the `adversarial-review` skill. Act as an independent adversarial reviewer performing an exhaustive code review. Inspect the supplied artifacts and relevant surrounding code or context yourself. Apply the supplied review principles in order. Cover the complete changed surface and relevant consumers, including success and failure paths, state transitions, concurrency, persistence, authorization, compatibility, boundary values, error handling, test fidelity and adequacy, and operational or documentation contracts as applicable. After the initial pass, keep looking for additional findings using fresh targeted passes over different risk dimensions and re-checking the surrounding code; do not stop after the first batch. Continue until a complete follow-up pass finds no new evidence-backed issue. Verify suspected issues before reporting them and deduplicate findings. Do not edit files, push changes, post comments, or mutate external state. Return only evidence-backed findings ordered by severity, with precise file and line references when available and a suggested resolution for each; include the review passes or risk dimensions covered and any residual risks or verification gaps.

If a reviewer fails, retry it once. If only one can run, or the user or repository rules out a provider, continue with the other. If neither can, launch one reviewer on the strongest model your subagent tool offers from an allowed provider.

If no allowed reviewer can run, say that plainly and perform a local adversarial pass without implying that an independent reviewer ran.

## Integrate the result

Continue useful local work while the reviewers run when the tasks do not conflict. Wait for both reviewers before presenting a final correctness judgment.

Combine and deduplicate both reviewers' findings. Independently confirm each reported issue against the current artifacts and trace it to the owning code path. Reject false positives and stale-scope findings. Do not implement fixes, post review feedback, or change external state unless the user's request separately authorizes those actions.

For a pull request, combine the independently reviewed findings with the verified automated review feedback from the PR. Deduplicate by underlying defect, resolve conflicts using the selected review state, and report the disposition of every automated review item (confirmed, fixed or stale, duplicate, unsupported, or unverified). Keep formal GitHub thread state separate from the current correctness judgment.

Report:

- Which reviewers and models ran, and any that did not
- Confirmed findings, ordered by severity, with suggested resolutions
- Any reviewer claims rejected after local verification
- Whether the work is correct and the smallest sufficient solution within the reviewed scope
- Residual risks and checks not performed
