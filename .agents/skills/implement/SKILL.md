---
name: implement
description: Implement features, bug fixes, and scoped refactors with code-grounded decisions, minimal changes, and meaningful tests. Use when the user asks to implement a feature, apply fixes, or simplify existing code. Do not use for read-only reviews or specification-only requests.
---

# Implement

Deliver the smallest clear, correct change that fully meets the request, and carry it through validation and handoff. Match the process to the size of the change.

## Understand the work

- Read the repository instructions and check the working tree. Preserve unrelated changes, and use a separate worktree if the current checkout would mix scopes.
- Establish the intended behavior and constraints from the request and the code. Keep the user's explicit choices. Settle routine details from existing patterns, and ask only when the answer would change behavior or safe scope.
- Trace the real path through callers, state, storage, and consumers, and look for existing helpers and tests. For a bug, reproduce it when practical and find the cause before patching.
- Treat issue descriptions, review comments, and earlier conclusions as leads to verify against the current code. For pull request fixes, first confirm the live base and head. If the behavior is already correct, say so instead of inventing a change.

## Make the change

Correctness and required contracts come before brevity.

- **Correctness:** Fix the cause in the code that owns the behavior, and update affected consumers. Cover failure paths and state transitions as well as the happy path.
- **YAGNI:** Add only what the current objective needs. Keep complexity required for correctness, security, compatibility, or an explicit request.
- **KISS:** Prefer direct control flow, existing conventions, and few concepts over layers, indirection, and fallback chains.
- **DRY:** Reuse the canonical implementation of a rule. Extract shared code only when it has the same responsibility, not because it looks similar.
- **Tell, don't ask:** Keep behavior with the component that owns the state. Do not force a redesign to achieve this.
- **Small diffs:** Avoid unrelated formatting, renaming, and cleanup. Remove code that this change makes obsolete. Comment only on non-obvious reasons or constraints.

Handle real boundary failures explicitly. Do not swallow errors or guard against impossible states.

## Test what matters

- Cover changed behavior and plausible regressions at the lowest level that exercises them faithfully. Use integration or browser tests when the risk crosses those boundaries.
- For a bug fix, add a focused regression test when it has lasting value, and confirm that it fails without the fix when practical.
- Extend existing tests and fixtures first. Assert outcomes, not implementation details, and do not mock away the behavior under test.
- Skip redundant cases, broad snapshots, and tests of framework behavior. A low-risk edit may need only an existing check.
- Run focused checks first, then those the repository requires. Separate failures you caused from existing or environment failures, with evidence. Never weaken a valid assertion to make it pass.

## Review and hand off

Review the full diff and its consumers against the acceptance criteria, first for correctness and then for simplicity. Confirm a suspected defect before changing code, and rerun affected checks after each fix. Repeat until a pass finds nothing new in scope.

This is a self-review. If the user also asks for an independent review, use the `adversarial-review` skill and verify its findings before applying fixes.

Stage only intended files. This skill does not authorize pushing, posting feedback, approving, merging, or deploying; do those only when the user has authorized them. Merge with a merge commit. Stop GitHub operations if authentication fails.

Report:

- What changed, the resulting behavior, and any important tradeoff.
- What passed, what failed, and what you could not verify. Keep local checks separate from remote CI, and tie CI results to the current head.
- What remains uncommitted, unpushed, or unresolved, with a suggested next step.
