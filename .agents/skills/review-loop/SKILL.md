---
name: review-loop
description: Repeatedly review and fix local work on a pull request branch with independent adversarial reviewers, stopping when the change is correct and minimal or a bounded review limit requires human judgment. Use when the user asks for a review loop or iterative adversarial review and implementation.
---

# Review Loop

Improve an authorized change's correctness while keeping its scope and implementation minimal. Use the `adversarial-review` skill for independent, read-only reviews and the `implement` skill for confirmed fixes. This skill authorizes neither pushing nor merging.

## Establish the review state

Read repository instructions and identify the objective, acceptance criteria, PR base and remote head, local branch and commits, and in-scope staged, unstaged, and untracked changes. Review the complete local result stacked on the PR branch, including fixes not yet pushed. Preserve unrelated work. Record the local state before each reviewer handoff so findings can be tied to the version reviewed.

## Run the bounded loop

Allow at most **three review rounds**, with **up to three fix-and-recheck cycles in each**. A round starts with fresh reviewers launched through `adversarial-review`, normally two. Unused cycles do not carry into another round. A round counts only if at least one independent reviewer finishes.

1. Give the fresh reviewers the current local state and a self-contained handoff. Do not pass prior reviewers' conclusions as facts. Independently verify each finding against the reviewed state. Reject stale, duplicate, unsupported, out-of-scope, or merely stylistic requests that would add churn without improving the current requirements.
2. If no confirmed in-scope issue remains, stop successfully. Otherwise use `implement` to address the confirmed issues with the smallest clear fix and meaningful validation. Keep changes local while review concerns remain.
3. Ask each reviewer that raised a confirmed issue to recheck the new local state: whether its concerns are resolved correctly and minimally and whether the fixes caused regressions. Independently verify any new claim. Repeat the fix and recheck while a concern remains and the limit allows it. If a reviewer cannot recheck, verify its concerns yourself, say so in the report, and let the next fresh round judge the fix.
4. Once no confirmed concern remains, start the next round.

Do not keep changing code to satisfy unsupported or pedantic preferences. If reviewers disagree about a substantive issue, resolve it from the code and acceptance criteria when possible; otherwise stop and ask for human judgment. Never treat silence, an unavailable reviewer, or an unverified claim as reviewer satisfaction.

## Stop and report

Stop when any of these is true:

- A fresh round finds no confirmed issue. This is the only successful end.
- A confirmed concern remains after the third recheck in a round.
- The third round ends with fixes, even if its reviewers accepted them.
- No independent reviewer can finish, or a substantive disagreement cannot be resolved.

At a limit, report remaining findings by severity, the evidence and suggested code-grounded resolution for each, validation performed, and whether further objections appear to be pedantic churn. Call out any remaining P0 or P1 issue explicitly; do not declare the change ready while one remains.

Keep local checks distinct from remote PR checks. Do not push until a fresh round is clean or the user has reviewed and authorized the result at the limit, even if the last reviewer accepted its fixes. After a successful loop, complete only delivery steps already authorized by the user; never infer permission to approve or merge. Report unpushed local changes clearly.

## Escalate early to a human

The limits are ceilings, not targets. Stop before reaching them when a verified finding shows that the PR's overall approach cannot meet the objective through focused, in-scope fixes; resolving it would require a broad redesign, a changed requirement or contract, or a material expansion of the PR. Also stop when several reasonable fixes have different user-visible or operational tradeoffs that the request does not settle, or when a P0/P1 issue cannot be corrected safely within the authorized scope. Do not spend remaining cycles making local patches around a known architectural problem.

Verify the reviewer's claim against the code before escalating. Explain the root issue, affected behavior, severity, why a focused fix is insufficient, and the smallest viable options with a recommended path. State which local changes and checks are complete and what remains unpushed. Continue routine fixes autonomously when the code and acceptance criteria already determine a safe resolution.
