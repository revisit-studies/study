# Visual Oddball

You will see one shape at a time. Most are circles; a few are squares. For each shape, answer **Circle** or **Square** as quickly and accurately as you can.

### How the trial order is constrained

In an oddball task, the rare *target* trials (here, 3 squares among 12 circles) are the ones being measured. A random order can bunch the targets together or leave a long stretch with none, which changes how surprising each target is, so the order is constrained using the `value` option, which applies a constraint to one value of a parameter and leaves the others free:

- `noRepeatWithin` with `"value": "square"`: after a square, at least **2 trials pass before the next square**. Circles may follow each other freely.
- `maxConsecutive` with `"value": "circle"`: at most **6 circles in a row**, so the squares are spread through the block instead of all landing near one end. Squares are already limited by the first constraint.
