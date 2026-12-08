# Stroop Test in HTML with Factors

This demo builds a Stroop test from [factors](https://revisit.dev/docs/designing-studies/factors/) and a single [HTML stimulus](https://revisit.dev/docs/designing-studies/html-stimulus/). None of the 10 trials is listed separately in the study config.

In a Stroop test, participants see a color word, such as RED, printed in an ink color, and report the ink color while ignoring the word. The ink can match the word (RED in red) or differ from it (RED in blue). When it differs, participants tend to respond more slowly and make more mistakes.

## How it works

The study config defines two factors:

- `color` with the levels `RED`, `YELLOW`, `GREEN`, `BLUE` and `BLACK`
- `congruence` with the levels `neutral` and `incongruent`

**Trials from factors.** The factor `stroopConditions` uses the `cross` action on `color` and `congruence`, which produces 10 conditions: each color word once as `neutral` and once as `incongruent`. A [factor block](https://revisit.dev/docs/typedoc/interfaces/FactorBlock/) in the sequence turns each condition into one trial and shows the trials in random order.

**One HTML page for every trial.** Each trial is a copy of the `stroopTrial` base component, a [website component](https://revisit.dev/docs/typedoc/interfaces/WebsiteComponent/) that loads `trial.html`. reVISit passes the trial's `color` and `congruence` values to the page as parameters. The page receives them with `Revisit.onDataReceive` from `revisit-communicate.js` and draws the word:

- For `neutral` trials, the ink color matches the word.
- For `incongruent` trials, the page picks one of the other four colors at random.

Because the page chooses the ink color, the HTML version can vary it in ways that are hard to express in the config alone. The ink color isn't known to the config, though, so this demo doesn't define a correct answer.

**Responses.** Participants answer with a [buttons response](https://revisit.dev/docs/typedoc/interfaces/ButtonsResponse/) below the stimulus that also accepts the number keys 1 to 5.

## Instructions to participants

On every trial, you will see a color word printed in an ink color that may or may not match the word. Report the **ink color** of the word while ignoring what the word says. Respond with the on-screen buttons or their number keys.

Try to respond as quickly and accurately as possible.

## Learn more

- [Factors](https://revisit.dev/docs/designing-studies/factors/): define conditions and combine them with actions such as `cross`.
- [HTML stimuli](https://revisit.dev/docs/designing-studies/html-stimulus/): build stimuli as HTML pages and exchange data with reVISit.
- [Study sequences](https://revisit.dev/docs/designing-studies/sequences/study-sequences/): control block order, including random order.
- [`cross` and `zip` actions](https://revisit.dev/docs/typedoc/interfaces/FactorCombinationExpression/): reference for combining factors.
- The [Markdown version of this demo](../demo-factors-markdown-stroop) renders the trials from a templated Markdown file and crosses every word with every ink color.
