# Stroop Test with Factors


## Overview of the implementation

This study shows how factors generate within- and between-subjects experiments without listing every trial separately in JSON using the example of the Stroop test. In a Stroop test, a word for a color (e.g., blue, red etc.) is shown to a participant using a font color which may or may not be the same as the word (e.g., the word red displayed in blue font). In a study testing the Stroop effect, different color words are displayed using either neutral or incongruent font color (the font color is congruent if it matches the word being displayed i.e., the word red displayed in red font). Thus, color here is a factor, which varies across stimuli in a within-subjects design. For this example, we vary font size as a between-subjects factor, purely for demonstrative purposes.

`color` is a within-subjects factor with five levels ("RED", "YELLOW", "GREEN", "BLUE", "BLACK"), and `fontSize` is a between-subjects factor with two levels ("24px" and "48px"). The sequence uses the `cross` action to create a tuple for every possible pair of value in `color` (e.g., ("RED", "RED"), ("RED", "YELLOW"), ("RED", "GREEN"), ...) where the first value in the tuple specifies the word that will be displayed and the second value in the tuple specifies font color. Referencing `color` twice in `cross` thus creates all 25 ordered pairs, while `as` exposes their generated parameters as `word` and `inkColor`.

The 25 trials are shown in a random order shaped by three `constraints`: `noRepeatWithin` keeps a word from reappearing until at least two other trials have passed, and `maxConsecutive` allows the same ink color on at most two trials in a row. A third, custom `rule` constraint is written in Datalog: `violation :- val(P, word, V), val(P - 1, inkColor, V).` reads "an order is invalid if the word at some position P names the ink color at position P - 1", so a trial's word never names the previous trial's ink color.


## Instructions to participants

In this experiment, you will be shown a word for a color (e.g., blue, red etc.) using a font color which may or may not be the same as the word (e.g., the word red displayed in blue font). On every trial, report the **ink color** of the displayed word while ignoring what the word says. Respond with the on-screen buttons or their corresponding number keys.

Try to respond as quickly and accurately as possible.
