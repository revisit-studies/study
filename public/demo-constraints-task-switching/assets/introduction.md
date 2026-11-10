# Task Switching

On each trial you will see a colored shape and a cue telling you which task to do:

- **Judge the color**: answer *Red* or *Blue*.
- **Judge the shape**: answer *Circle* or *Square*.

Respond as quickly and accurately as you can.

### How the trial order is constrained

Switch costs are measured by comparing trials where the task changes with trials where it repeats, so the order is built to keep that comparison fair:

- `maxConsecutive`: the same task appears at most **3 trials in a row**.
- A `rule` with two **counts**: the number of task switches and task repeats differ by **at most one**. Helper predicates `switch(P)` and `repeat(P)` define the two kinds of transition.
- A `rule` comparing two parameters at once: the **same colored shape never appears twice in a row**, which would make repeats easier for reasons unrelated to the task.
