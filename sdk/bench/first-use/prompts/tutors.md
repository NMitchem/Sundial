A tutoring agency gives each student one tutor for the same hour, so no tutor can take two students. `fee[student][tutor]` is the fee. A tutor missing from a student's list can't teach them. Pairs in `agreed` are promised and must stay. The agency wants the lowest total fee.

Then the tutor in `withdrawn` says they can no longer teach that one student. They can still teach others. The student in `asking` is on the phone and wants to know which tutors they can still choose. Only offer a tutor if every other student can still get one, and show what the best complete plan would cost with that choice.

Separately, `request` asks: after the withdrawal, can this student have this tutor in a complete plan, and what would the cheapest such plan cost?

Print:

```
{
  "plan": { "<student>": "<tutor>", ... },     // the cheapest plan before the withdrawal
  "cost": <its total>,
  "choices": [                                  // after the withdrawal, one entry per tutor the asking student can choose, cheapest first
    { "tutor": "<tutor>", "cost": <total of the best complete plan>, "plan": { "<student>": "<tutor>", ... } }
  ],                                            // [] if no complete plan is left
  "request": { "possible": true or false, "cost": <total> or null }
}
```
