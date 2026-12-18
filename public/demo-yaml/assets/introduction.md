This is an example study to show how to use YAML to design a study, instead of the usual JSON.

It is the same study as the [HTML as a Stimulus](https://revisit.dev/study/demo-html) demo: reVISit reads a `config.yaml` the same way as a `config.json`, so every option works the same in both. YAML needs fewer quotes and brackets, and it allows comments, which the config uses to explain a few choices.

## Interactive bar chart (first and second trial)

The first two trials show an interactive D3 bar chart. reVISit passes each trial's data to the chart from the `parameters` in the config, and the chart sends the clicked bar back to reVISit as the answer, which is also stored in the study provenance.

The second chart also has a regular reVISit question below it, so an HTML stimulus and normal responses can share a trial.

## External website (third trial)

The last trial embeds an external website, a chart from Our World in Data, with a regular reVISit dropdown question below it.

## Relevant files:
 * [The Config](https://github.com/revisit-studies/study/blob/main/public/demo-yaml/config.yaml)
 * [bar-chart-interaction.html](https://github.com/revisit-studies/study/blob/main/public/demo-yaml/assets/bar-chart-interaction.html)

## Relevant documentation:
 * [How Does It Work?](https://revisit.dev/docs/getting-started/how-does-it-work/): the study config
 * [HTML](https://revisit.dev/docs/designing-studies/html-stimulus/): HTML stimuli, passing data in, and sending answers back
 * [Base Components and Inheritance](https://revisit.dev/docs/getting-started/how-does-it-work/#base-components-and-inheritance): reusing one stimulus with different data
