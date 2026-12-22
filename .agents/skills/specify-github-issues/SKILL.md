---
name: specify-github-issues
description: Turn explicitly named GitHub issues into concise, implementation-ready specifications through evidence gathering, targeted questions, and a challenge to unnecessary scope. Use when the user asks to specify, clarify, or prepare issues by number or URL. Do not use to process an unspecified backlog.
---

# Specify GitHub Issues

Write a specification that another engineer can implement without rediscovering the problem, affected surface, edge cases, or acceptance criteria. Treat the issue and its proposed solution as claims to investigate.

Do not change anything on GitHub until the user approves the exact draft and authorizes the update.

## 1. Investigate

Require at least one issue number or URL, and confirm that each is an open issue, not a pull request. Read its body, labels, comments, and linked context, then the relevant code, interface, contracts, and tests. If it already has a `Specification` section or `specified` label, ask whether to revise or skip it.

Establish what applies:

- Who is affected, the trigger, current behavior, desired outcome, and reproduction.
- The exact URL, route, endpoint, or entry point.
- The interface elements and their loading, empty, error, disabled, responsive, and accessibility states.
- The code, data, storage, permissions, and external contracts involved.
- What must not change, non-goals, edge cases, and how to verify success.

## 2. Ask

Ask only about material decisions the evidence cannot settle. Give each question a recommended default and a short reason. Separate confirmed facts from recommendations and open risks, then stop and wait for answers. Never hide a material gap behind an unmarked assumption.

If nothing material is open, go straight to the draft.

## 3. Challenge the scope and draft

Check the request against the code before drafting:

- Does it solve the confirmed problem, or only implement a preferred mechanism?
- Could an existing component, route, option, or utility do it with less code and state?
- Is every new abstraction, dependency, field, endpoint, migration, and interface state necessary?
- Does it duplicate a source of truth or add security, privacy, accessibility, or operational risk?

If the evidence does not support the scope, say so and offer the smallest sufficient alternative. Keep complexity needed for correctness, security, compatibility, accessibility, or an accepted requirement. Settle material disagreements before drafting.

Show the exact Markdown and stop for approval. Omit sections that do not apply, and do not prescribe an implementation when several simple ones would work.

```markdown
## Specification

### Summary
The confirmed problem and smallest sufficient outcome.

### Affected surface
- Users and trigger or reproduction:
- URLs, routes, endpoints, or entry points:
- Interface elements and states:
- Code, data, storage, or external contracts:

### Required behavior
Observable success, failure, and edge-case behavior.

### Acceptance criteria
- [ ] Testable behavior, including negative cases and what must not change.

### Tests and verification
- Unit, integration, end-to-end, or manual checks:

### Non-goals and assumptions
- Confirmed boundaries and accepted assumptions only.
```

## 4. Apply the approved draft

1. Fetch the issue's body, labels, and comments again. If anything changed materially, reconcile the draft and get approval again.
2. Add or update only the `Specification` section, and preserve the rest of the body.
3. Add the `specified` label, or the one the user named. Report it if the label cannot be added.
4. Fetch the issue once more to verify both changes.

Do not close the issue or change its priority, assignees, or milestone unless asked.

Report the issue link, what was updated, the decisions and assumptions made, and remaining risks. If an issue is not ready, report the question blocking it.
