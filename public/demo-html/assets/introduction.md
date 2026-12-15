This is an example study to show how to embed HTML elements into the study page.

## Interactive bar chart (first and second trial)

The first two trials show an interactive D3 bar chart. reVISit passes each trial's data to the chart from the `parameters` in the config, and the chart sends the clicked bar back to reVISit as the answer, which is also stored in the study provenance. The HTML file needs three things for this:

 1. It includes `revisit-communicate.js`.
 2. It reads the parameters with `Revisit.onDataReceive`.
 3. It sends the answer with `Revisit.postAnswers`.

## HTML stimulus and regular questions together (second trial)

The second chart also has a regular reVISit question below it, so an HTML stimulus and normal responses can share a trial. Because a component's `response` list is merged with its base component's by position, that trial repeats the chart's response first and adds the new question second.

## External website (third trial)

The last trial embeds an external website, a chart from Our World in Data, with a regular reVISit dropdown question below it.

## Correct answers

Every question in this study has a correct answer in the config, so answers can be scored in the analysis.

## Relevant files:
 * [The Config](https://github.com/revisit-studies/study/blob/main/public/demo-html/config.json)
 * [bar-chart-interaction.html](https://github.com/revisit-studies/study/blob/main/public/demo-html/assets/bar-chart-interaction.html)

## Relevant documentation:
 * [HTML](https://revisit.dev/docs/designing-studies/components/html/): HTML stimuli, passing data in, and sending answers back
 * [Base Components and Inheritance](https://revisit.dev/docs/getting-started/how-does-it-work/#base-components-and-inheritance): reusing one stimulus with different data
 * [Forms](https://revisit.dev/docs/designing-studies/responses/forms/): the reactive, radio, and dropdown responses
 * [Correct Answers and Training](https://revisit.dev/docs/designing-studies/responses/answers-trainings/): the correct answers
 * [Navigation](https://revisit.dev/docs/designing-studies/responses/navigation/#previous): the Previous button on the last trial
