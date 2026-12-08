# 2-Back Memory

You will see one letter at a time. For each letter, answer **Match** if it is the same as the letter shown **two letters ago**, and **No match** otherwise.

### How the trial order is constrained

This is the 2-back example from the SweetPea paper (Musslick et al., 2022). A random order of letters can easily contain no targets at all, or a long run of them, so the order is constrained:

- `noRepeatWithin`: the same letter never appears **back-to-back**. Those trials would be *lures*: they match one letter back, not two.
- A `rule` with a helper predicate `target(P)` and two **counts**: every participant sees **at least 2 and at most 3 targets**. No built-in constraint can count targets, so this is written in the Datalog rule language, and it is the only demo that uses it.
