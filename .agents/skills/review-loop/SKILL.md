---
name: review-loop
description: Alternate independent adversarial reviews with fixes on local pull request work until a fresh review is clean or a fixed limit calls for human judgment. Use when the user asks for a review loop or for repeated review and fixing.
---

# Review Loop

Use the `adversarial-review` skill for independent reviews and the `implement` skill for confirmed fixes. This skill does not authorize pushing or merging.

## Set up

Identify the objective, acceptance criteria, pull request base and remote head, and all in-scope local work: commits plus staged, unstaged, and untracked changes. Review that complete local result. Preserve unrelated work, and record the state given to the reviewers so that findings can be tied to it.

## Run the loop

Use at most **three review rounds**, with at most **three fix-and-recheck cycles each**. Each round is one run of `adversarial-review` with fresh reviewers, and counts only if at least one independent reviewer finishes. Unused cycles do not carry over. These are limits, not targets.

1. Start a round on the current state. Do not pass on earlier reviewers' conclusions as facts.
2. Verify each finding. Reject any that are stale, duplicate, unsupported, out of scope, or only stylistic. If no confirmed issue or serious unverified claim remains, stop: the loop succeeded.
3. Fix the confirmed issues with the smallest clear change and suitable validation. Keep the fixes local.
4. Ask each reviewer that raised a confirmed issue whether it is resolved and whether the fixes caused regressions. If a reviewer cannot be resumed, give a replacement on the same model its findings and the new state; this continues the same round. Verify any new claims, and repeat from step 3 while confirmed concerns and cycles remain.
5. Once no confirmed concerns remain, start the next round. After the third, stop for human review instead of starting a fourth.

Resolve disagreements between reviewers from the code and acceptance criteria. An unavailable reviewer, silence, your own self-review, or an unverified claim never counts as approval.

## Stop early for a human

Stop and ask when:

- No independent reviewer can finish a review or a required recheck.
- A serious claim cannot be confirmed or ruled out.
- A confirmed concern remains after a round's third cycle.
- The overall approach cannot meet the objective without a redesign, a changed requirement, or a much larger pull request.
- Reasonable fixes have different user-visible or operational tradeoffs that the request does not settle.
- A P0 or P1 issue cannot be fixed safely within the authorized scope.
- Reviewers disagree on something substantive that the code cannot settle.

Verify the claim first. Then explain the root issue, its severity and effect, why a focused fix is not enough, and the smallest viable options with your recommendation.

## Report

Report the rounds run, fixes made, validation performed, and any unpushed changes. List remaining findings by severity with evidence and a suggested fix, and say whether further objections look like churn. Do not call the change ready while a P0 or P1 issue remains. Keep local checks separate from remote CI.

Push only if the user has authorized it, and only after a fresh review is clean or the user has accepted the result at the limit.
