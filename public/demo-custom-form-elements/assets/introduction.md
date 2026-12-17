This example study shows how to build your own form elements when reVISit's built-in responses don't fit a task. It has five: shape buttons, a smiley rating slider, an HSL color picker, a clock dial, and a points split.

For non-standard UI elements that collect answers, **a custom form element is usually a better choice than building the input into a React or HTML stimulus**: reVISit checks, grades, saves, and replays its answer like any built-in response. See [when to use one](https://revisit.dev/docs/designing-studies/custom-form-elements/) in the docs.

## How it works

A custom form element is a React component that is the default export of a file under `src/public/`. The config uses it as a response with `"type": "custom"`, and its `path` is relative to `src/public/`: the file `src/public/demo-custom-form-elements/assets/ShapeButtons.tsx` is `demo-custom-form-elements/assets/ShapeButtons.tsx` in the config. It stores the answer with `field.setValue`. The [docs](https://revisit.dev/docs/designing-studies/custom-form-elements/) cover the rest, including matching the built-in look and replays.

## Examples

 * **Shape buttons and smiley slider (first trial):** the shape's name is the answer, so the correct answer is just `"triangle"`. The 1–5 rating has no correct answer. One trial can hold several responses, custom or built-in.
 * **HSL color picker (second trial):** the answer is an object such as `{ "h": 28, "s": 85, "l": 55 }`, graded by an exported `score` function for partial credit. Close enough counts as correct: the correct answer sets `correctnessThreshold` to 0.9, about 3° of hue or 2% of lightness away, and **Check Answer** shows your score.
 * **Clock dial (third trial):** an SVG dial that works with mouse, touch, and keyboard. The answer is a string such as `"4:30"`, so the correct answer is the same string.
 * **Points split (last trial):** one number input per factor, written as one custom form element so the points are saved together as one answer, such as `{ "Data source": 50, "Design": 30, "Author": 20 }`. One exported `validate` function checks that they add up to 100, which no built-in response can do. The factors and the total come from the response's `parameters` in the config. If you only need the same few questions in many places, with a separate answer each, a [base component](https://revisit.dev/docs/getting-started/how-does-it-work/#base-components-and-inheritance) is simpler and needs no code.

## Relevant files
 * [The Config](https://github.com/revisit-studies/study/blob/080ced865ffed2fa7bc650fc7b9ea88867987696/public/demo-custom-form-elements/config.json)
 * [ShapeButtons.tsx](https://github.com/revisit-studies/study/blob/080ced865ffed2fa7bc650fc7b9ea88867987696/src/public/demo-custom-form-elements/assets/ShapeButtons.tsx)
 * [SmileySlider.tsx](https://github.com/revisit-studies/study/blob/080ced865ffed2fa7bc650fc7b9ea88867987696/src/public/demo-custom-form-elements/assets/SmileySlider.tsx)
 * [HslColorPicker.tsx](https://github.com/revisit-studies/study/blob/080ced865ffed2fa7bc650fc7b9ea88867987696/src/public/demo-custom-form-elements/assets/HslColorPicker.tsx)
 * [ClockDial.tsx](https://github.com/revisit-studies/study/blob/080ced865ffed2fa7bc650fc7b9ea88867987696/src/public/demo-custom-form-elements/assets/ClockDial.tsx)
 * [PointsSplit.tsx](https://github.com/revisit-studies/study/blob/080ced865ffed2fa7bc650fc7b9ea88867987696/src/public/demo-custom-form-elements/assets/PointsSplit.tsx)

## Relevant documentation
 * [Custom Form Elements](https://revisit.dev/docs/designing-studies/custom-form-elements/): building, validating, scoring, and replaying custom form elements
 * [Correct Answers and Training](https://revisit.dev/docs/designing-studies/answers-trainings/): correct answers and custom scoring
