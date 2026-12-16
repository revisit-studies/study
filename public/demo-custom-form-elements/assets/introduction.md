This is an example study to show how to build your own form elements when reVISit's built-in responses don't fit a task.

## Shape-sorter buttons (first trial)

The first trial shows an object, and you click the shape it matches: a triangle, a circle, or a square. The buttons are a custom form element, a React component that takes the place of a built-in response. A custom form element needs three things:

 1. It lives in `src/public/`, so reVISit compiles it with the rest of the app. The response's `path` is relative to that folder: the file `src/public/demo-custom-form-elements/assets/ShapeButtons.tsx` is `demo-custom-form-elements/assets/ShapeButtons.tsx` in the config.
 2. It is the file's default export, and the config uses it as a response with `"type": "custom"`.
 3. It stores the answer with `field.setValue`, so reVISit saves, validates, and tracks it like any other answer.

The answer is the shape's name, so the correct answer in the config is just `"triangle"`.

## Smiley rating slider (first trial)

Below the shapes, the same trial asks how fun the task was on a 5-point scale. The slider's thumb is a face that changes from super sad to very happy as you move it, something the built-in slider response can't do. The answer is the point's number, from 1 to 5. A trial can mix custom and built-in responses, or use several custom ones like this.

## HSL color picker (second trial)

This trial asks you to match a color with hue, saturation, and lightness sliders. The answer is an object such as `{ "h": 28, "s": 85, "l": 55 }`. An exact match is unlikely, so the file also exports a `score` function: reVISit calls it with the picked color and the correct answer, and it returns a score between 0 and 1 based on how close the two colors are.

To check an answer before the participant continues, a custom form element can also export a `validate` function. The [Form Elements demo](https://revisit.dev/study/demo-form-elements/) shows one.

## Clock dial (last trial)

The last trial shows a time on a digital clock, and you turn the hand of a dial to the same time, by dragging it or with the arrow keys. The dial is drawn as an SVG, so it can look like anything the task needs. Its answer is a string such as `"4:30"`, so the correct answer in the config is the same string and needs no `score` function. For keyboard and screen-reader users, the dial behaves as a slider.

## Relevant files:
 * [The Config](https://github.com/revisit-studies/study/blob/main/public/demo-custom-form-elements/config.json)
 * [ShapeButtons.tsx](https://github.com/revisit-studies/study/blob/main/src/public/demo-custom-form-elements/assets/ShapeButtons.tsx)
 * [SmileySlider.tsx](https://github.com/revisit-studies/study/blob/main/src/public/demo-custom-form-elements/assets/SmileySlider.tsx)
 * [HslColorPicker.tsx](https://github.com/revisit-studies/study/blob/main/src/public/demo-custom-form-elements/assets/HslColorPicker.tsx)
 * [ClockDial.tsx](https://github.com/revisit-studies/study/blob/main/src/public/demo-custom-form-elements/assets/ClockDial.tsx)

## Relevant documentation:
 * [Custom Form Elements](https://revisit.dev/docs/designing-studies/responses/custom-form-elements/): building, validating, and tracking custom responses
 * [Correct Answers and Training](https://revisit.dev/docs/designing-studies/responses/answers-trainings/): the correct answers and custom scoring
