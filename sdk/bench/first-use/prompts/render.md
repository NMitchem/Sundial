A studio has prepaid a number of render minutes and every one of them gets used. `gains` lists what each extra whole minute adds to that scene's quality score, in order: the first number is for the first minute, the second for the second, and so on. A scene can't use more minutes than its list has, and must get at least `min` of them. The studio wants the highest total score.

Work out the best split of `budget` minutes. Then the client changes it to `newBudget` and you need the best split again. If a budget can't be used exactly, the answer for it is null.

Separately, `target` is a score the client would be happy with. What is the smallest number of minutes, used in full, that can reach at least that score?

Print:

```
{
  "before": { "minutes": { "<scene>": <minutes>, ... }, "value": <total score> } or null,   // for budget
  "after":  { "minutes": { "<scene>": <minutes>, ... }, "value": <total score> } or null,   // for newBudget
  "request": { "budget": <smallest number of minutes> or null }                              // null if the target can't be reached
}
```
