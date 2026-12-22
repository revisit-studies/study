---
name: babysit
description: Shepherd one GitHub pull request until its current head is verifiably green, by handling automated review threads, fixing CI failures it caused, and monitoring for new activity. Use when the user asks to babysit, shepherd, or keep watching a pull request. Do not use for a one-time status check or to merge.
---

# Babysit a Pull Request

Own the follow-through for one pull request across review and CI cycles. A pushed fix or a single green snapshot is not the end.

Resolve the exact repository and pull request from the request or the current branch. To keep going between events, use what your environment provides, such as a pull request watch, goal, background monitor, or scheduled wake-up. Do not replace an unrelated active goal. If nothing is available, loop within this turn and say that monitoring stops when the turn ends.

## Authority

A babysit request authorizes these actions on the pull request's existing branch:

- Make, commit, and push minimal fixes, with focused tests where needed, for verified automated review findings and CI failures the branch caused.
- Reply to and resolve automated review threads once the concern is fixed or shown not to apply.
- Retry a check once per head when evidence points to a transient infrastructure failure.

It does not authorize merging, approving, marking ready for review, changing the base, force-pushing, dismissing reviews, resolving human threads, changing secrets, or deploying. Ask first.

Preserve unrelated local work. Use a clean worktree at the pull request head if the current checkout is dirty or on another branch.

## Each cycle

1. **Refresh.** Fetch the refs and read the pull request's state, head SHA, mergeability, reviews, checks, and review threads. Use a source that reports whether threads are resolved, such as GitHub's GraphQL `reviewThreads`; flat comments do not. Stop and report if the pull request is closed or merged, or if you cannot push to its branch.
2. **Handle automated threads.** Identify the automated code reviewers this repository uses, such as Codex, Claude, or Copilot, from author metadata. Leave human, security scanner, and ambiguous threads alone and report them. Check each finding against the current code. If it is valid, fix it, validate the fix, and push it before resolving the thread. If it is already fixed or does not apply, reply with evidence and then resolve it. An outdated marker is not proof that a concern was addressed.
3. **Fix CI.** Read the failing logs and decide whether the cause is the branch, the base, or infrastructure. Reproduce branch failures when practical, make the narrowest fix, and validate it locally before pushing. Do not rerun a deterministic failure unchanged.
4. **Wait.** Wait for running checks and automated reviews. Give updates when something changes, not on every poll. Any new commit, thread, review, or check starts another cycle, and results from an older SHA do not count.

Do not turn a narrow finding into broader cleanup.

## Done

Finish only when a final refresh, after checks and automated reviews have settled, shows all of these on one unchanged head SHA:

- The pull request is open and has no merge conflict.
- Every automated review thread is resolved, and no automated review of this head requests changes.
- Every required check is accepted by GitHub, and every relevant check has succeeded or was intentionally skipped. Pending, cancelled, timed-out, stale, and action-required checks are not green.
- All fixes are committed and pushed.

End any goal, watch, or scheduled wake-up you started for this request, whether you finished or had to stop. Report the URL, head SHA, threads resolved, check results, changes made, and anything left out. List unresolved human threads and do not call the review complete while they remain. They block completion only if the user asked you to handle them.

If you need new authority, a product decision, credentials, or a destructive action, ask instead of guessing.
