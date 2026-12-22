---
name: write-pull-request
description: Draft or revise a pull request title and description for senior engineering review, grounded in the actual diff and using a fixed architecture-first template. Use when asked to write, create, or update a pull request or its description. Do not use for reviewing someone else's code.
---

# Write Pull Request

Write as the engineer responsible for the change. Help a senior reviewer understand why it exists, how responsibilities and data or control flow moved, and where risk remains.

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

Use these five sections in order:

```markdown
## Why

<The problem or constraint, why it matters now, and any related issue.>

## Architecture

<The previous path and the new one: ownership, boundaries, data or control flow, invariants, and the reasons for material decisions. Include compatibility limits, non-goals, and tradeoffs the evidence supports.>

## User-facing impact

<What a user will notice, or "No user-facing changes." Include screenshots only when they exist and help.>

## Validation

- `<command or check>` — <result>
- <manual or remote check> — <result or status>

## Risk and rollout

<Concrete regression risks and any migration, configuration, deployment, monitoring, rollback, or ordering needs. If none, say so.>
```

Give `Architecture` the most detail when the change is architectural. For a small change, say that it is small instead of padding the section.

## Style

- Be direct, specific, and candid about uncertainty. Use active voice and short paragraphs.
- Explain behavior and decisions: what changed, why this layer owns it, and what follows. Do not narrate files or restate the diff.
- Match confidence to evidence: "The unit suite passed," not "This is fully tested."
- Avoid stock phrases such as "This PR aims to," "leverages," "seamless," "robust," and "comprehensive," along with decorative emoji and closing summaries.
- Do not refer to yourself as an assistant or describe how the text was written.

Use the shortest description that lets the reviewer make a decision.
