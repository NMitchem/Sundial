A support team gives every case to one caseworker. A caseworker can hold several cases, up to their `maxCases`. `fit[case][worker]` scores how well they suit it, and higher is better. A worker missing from a case's list can't take it. The team wants the highest total fit with every case covered.

Then the worker in `leaving` quits. Every case may be reassigned. Work out the best plan without them.

Separately, `request` asks: with everyone still on the team, could this worker hold this case in a complete plan, and what is the highest total fit if they did?

Print:

```
{
  "before": { "plan": { "<case>": "<worker>", ... }, "fit": <total> },             // the best plan with everyone
  "after": { "plan": { "<case>": "<worker>", ... }, "fit": <total> } or null,      // the best plan without the leaver, null if some case can't be covered
  "request": { "possible": true or false, "fit": <total> or null }
}
```
