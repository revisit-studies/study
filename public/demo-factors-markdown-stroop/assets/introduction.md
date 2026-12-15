# Stroop Test with Factors

This demo builds a Stroop test from [factors](https://revisit.dev/docs/designing-studies/sequences/factors/) and a single [templated](https://revisit.dev/docs/designing-studies/components/templating/) Markdown file. None of the 25 trials is listed separately in the study config.

In a Stroop test, participants see a color word, such as RED, printed in an ink color, and report the ink color while ignoring the word. The ink can match the word (RED in red) or differ from it (RED in blue). When it differs, participants tend to respond more slowly and make more mistakes.

## How it works

The study config defines two factors:

- `color` with the levels `RED`, `YELLOW`, `GREEN`, `BLUE` and `BLACK`
- `fontSize` with the levels `24px` and `48px`

**Within-subjects trials.** The factor `stroopConditions` uses the `cross` action on `color` twice, which produces all 25 ordered pairs of word and ink color. Five pairs match and 20 don't. The `as` field names the two values of each pair `word` and `inkColor`. A [factor block](https://revisit.dev/docs/typedoc/interfaces/FactorBlock/) in the sequence turns each pair into one trial and shows the trials in random order.

**Between-subjects factor.** `fontSize` is listed under `betweenSubjects`, so each participant is assigned one font size for the whole study. Open a study link ending in `?fontSize=48px` to assign that level to a new participant. The study card provides links for both levels. In studies with multiple between-subjects factors, each parameter pins one factor and the remaining factors are assigned automatically. Stage limits and disabled combinations still apply.

Plain values such as `?size=24` work when they match one level. If a factor has both the number `24` and the text `24`, use the link from the study card or write `?size=number:24` or `?size=string:24` to choose explicitly.

**One Markdown file for every trial.** Each trial is a copy of the `stroopTrial` base component, a [Markdown component](https://revisit.dev/docs/typedoc/interfaces/MarkdownComponent/). Its file contains the placeholders `\{{word}}`, `\{{inkColor}}` and `\{{fontSize}}`, and reVISit fills them in with the trial's values. An inline `style` attribute applies the ink color and font size.

**Responses and correct answers.** Participants answer with a [buttons response](https://revisit.dev/docs/typedoc/interfaces/ButtonsResponse/) that also accepts the number keys 1 to 5. The correct answer is templated as `\{{inkColor}}`, so each trial records whether the participant was right. See [answers and training](https://revisit.dev/docs/designing-studies/responses/answers-trainings/) for how correct answers are stored and used.

## Instructions to participants

On every trial, you will see a color word printed in an ink color that may or may not match the word. Report the **ink color** of the word while ignoring what the word says. Respond with the on-screen buttons or their number keys.

Try to respond as quickly and accurately as possible.

## Learn more

- [Factors](https://revisit.dev/docs/designing-studies/sequences/factors/): define conditions, combine them with actions such as `cross`, and assign factors between subjects.
- [Templating](https://revisit.dev/docs/designing-studies/components/templating/): use placeholders in component files and configs.
- [Study sequences](https://revisit.dev/docs/designing-studies/sequences/study-sequences/): control block order, including random order.
- [`cross` and `zip` actions](https://revisit.dev/docs/typedoc/interfaces/FactorCombinationExpression/): reference for combining factors and naming their outputs with `as`.
