This example study shows how to build your own form elements when reVISit's built-in responses don't fit a task. It has five: shape buttons, a smiley rating slider, an HSL color picker, a clock dial, and a group of standard inputs bundled into one element.

For non-standard UI elements that collect answers, **a custom form element is usually a better choice than building the input into a React or HTML stimulus**: reVISit checks, grades, saves, and replays its answer like any built-in response. See [when to use one](https://revisit.dev/docs/designing-studies/responses/custom-form-elements/#when-to-use-a-custom-form-element) in the docs.

## How it works

A custom form element is a React component that is the default export of a file under `src/public/`. The config uses it as a response with `"type": "custom"`, and its `path` is relative to `src/public/`: the file `src/public/demo-custom-form-elements/assets/ShapeButtons.tsx` is `demo-custom-form-elements/assets/ShapeButtons.tsx` in the config. It stores the answer with `field.setValue`. The [docs](https://revisit.dev/docs/designing-studies/responses/custom-form-elements/) cover the rest, including matching the built-in look and replays.

## Examples

 * **Shape buttons and smiley slider (first trial):** the shape's name is the answer, so the correct answer is just `"triangle"`. The 1–5 rating has no correct answer. One trial can hold several responses, custom or built-in.
 * **HSL color picker (second trial):** the answer is an object such as `{ "h": 28, "s": 85, "l": 55 }`, graded by an exported `score` function for partial credit.
 * **Clock dial (third trial):** an SVG dial that works with mouse, touch, and keyboard. The answer is a string such as `"4:30"`, so the correct answer is the same string.
 * **Bundled inputs (last trial):** chart type buttons, a confidence number, and a rationale, built from standard inputs but written as one custom form element. Bundling them means the three are saved together as one answer, such as `{ "chartType": "Line", "confidence": 90, "rationale": "…" }`, and one exported `validate` function can check them together: you can only continue with a chart type and a confidence of at least 70. The chart types and the minimum come from the response's `parameters` in the config, so the same element can be reused with other settings. If you only need the same few questions in many places, with a separate answer each, a [base component](https://revisit.dev/docs/getting-started/how-does-it-work/#base-components-and-inheritance) is simpler and needs no code.

## Relevant files
 * [The Config](https://github.com/revisit-studies/study/blob/main/public/demo-custom-form-elements/config.json)
 * [ShapeButtons.tsx](https://github.com/revisit-studies/study/blob/main/src/public/demo-custom-form-elements/assets/ShapeButtons.tsx)
 * [SmileySlider.tsx](https://github.com/revisit-studies/study/blob/main/src/public/demo-custom-form-elements/assets/SmileySlider.tsx)
 * [HslColorPicker.tsx](https://github.com/revisit-studies/study/blob/main/src/public/demo-custom-form-elements/assets/HslColorPicker.tsx)
 * [ClockDial.tsx](https://github.com/revisit-studies/study/blob/main/src/public/demo-custom-form-elements/assets/ClockDial.tsx)
 * [CombinedInputs.tsx](https://github.com/revisit-studies/study/blob/main/src/public/demo-custom-form-elements/assets/CombinedInputs.tsx)

## Relevant documentation
 * [Custom Form Elements](https://revisit.dev/docs/designing-studies/responses/custom-form-elements/): building, validating, scoring, and replaying custom form elements
 * [Correct Answers and Training](https://revisit.dev/docs/designing-studies/responses/answers-trainings/): correct answers and custom scoring
