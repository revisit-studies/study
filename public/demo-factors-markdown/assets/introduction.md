# Markdown Templating with Factors

This demo shows how [factors](https://revisit.dev/docs/designing-studies/sequences/factors/) and [templating](https://revisit.dev/docs/designing-studies/components/templating/) let one Markdown file serve as the stimulus for every condition of a study.

## How it works

The study config defines two factors:

- `animal` with the levels `cat` and `dog`
- `color` with the levels `blue` and `orange`

A third factor, `animalColor`, combines them with the `cross` action. It produces all four combinations: blue cat, orange cat, blue dog and orange dog.

A [factor block](https://revisit.dev/docs/typedoc/interfaces/FactorBlock/) in the sequence turns `animalColor` into four trials. Each trial is a copy of the `factorTemplate` base component, a [Markdown component](https://revisit.dev/docs/typedoc/interfaces/MarkdownComponent/) that receives its combination's values as the parameters `animal` and `color`.

The Markdown file contains the placeholders `\{{animal}}` and `\{{color}}`. When a trial is shown, reVISit replaces them with that trial's values. You don't need to write a separate file for each condition.

## What you will see

The next four pages render the same Markdown file, each with a different animal and color. They have no questions, so click **Next** to move through them.

## Learn more

- [Factors](https://revisit.dev/docs/designing-studies/sequences/factors/): define conditions and combine them with actions such as `cross`, `zip` and `sample`.
- [Templating](https://revisit.dev/docs/designing-studies/components/templating/): use placeholders in component files and configs.
- [`cross` and `zip` actions](https://revisit.dev/docs/typedoc/interfaces/FactorCombinationExpression/): reference for combining factors.
