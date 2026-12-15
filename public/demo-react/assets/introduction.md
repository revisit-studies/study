This is an example study to show how to use a React component as a stimulus.

## Interactive bar chart (first and second trial)

Both trials show an interactive D3 bar chart written as a React component. reVISit passes each trial's data to the chart from the `parameters` in the config, and the chart sends the clicked bar back to reVISit as the answer. The component needs three things for this:

 1. It lives in `src/public/`, so reVISit compiles it with the rest of the app. The config's `path` is relative to that folder: the file `src/public/demo-react/assets/BarChart.tsx` is `demo-react/assets/BarChart.tsx` in the config.
 2. It reads the data from its `parameters` prop.
 3. It sends the answer with its `setAnswer` prop.

This is the same chart as in the [HTML demo](https://revisit.dev/study/demo-html/), so you can compare both ways to build a custom stimulus.

## React stimulus and regular questions together (second trial)

The second chart also has a regular reVISit question below it, so a React stimulus and normal responses can share a trial. Because a component's `response` list is merged with its base component's by position, that trial repeats the chart's response first and adds the new question second.

## Correct answers

Every question in this study has a correct answer in the config, so answers can be scored in the analysis.

## Relevant files:
 * [The Config](https://github.com/revisit-studies/study/blob/main/public/demo-react/config.json)
 * [BarChart.tsx](https://github.com/revisit-studies/study/blob/main/src/public/demo-react/assets/BarChart.tsx)

## Relevant documentation:
 * [React](https://revisit.dev/docs/designing-studies/components/react/): React stimuli, passing data in, and sending answers back
 * [Base Components and Inheritance](https://revisit.dev/docs/getting-started/how-does-it-work/#base-components-and-inheritance): reusing one stimulus with different data
 * [Forms](https://revisit.dev/docs/designing-studies/responses/forms/): the reactive and radio responses
 * [Correct Answers and Training](https://revisit.dev/docs/designing-studies/responses/answers-trainings/): the correct answers
