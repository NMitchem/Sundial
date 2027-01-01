A clinic fills several posts at the same time, one person per post, and nobody can hold two posts. `pay[post][person]` is what it costs to put that person on that post. A person missing from a post's list isn't qualified for it. The clinic always starts from the cheapest complete plan.

Then `calledOut` phones in sick. They had a post in that plan and now can't work anywhere. The manager wants to see everyone who could take over that post. Other staff may be moved around to make it work, but at most `maxOtherChanges` of the other posts may end up with a different person than in the original plan.

Separately, `request` asks: if nobody were sick, could this person do this post in a complete plan, and what would the cheapest such plan cost?

Print:

```
{
  "plan": { "<post>": "<person>", ... },      // the original cheapest plan
  "cost": <its total>,
  "cover": [                                   // one entry per person who could take the sick person's post, cheapest first
    { "person": "<who takes the post>", "cost": <total of the cheapest allowed plan>, "plan": { "<post>": "<person>", ... } }
  ],                                           // [] if nobody can
  "request": { "possible": true or false, "cost": <total> or null }
}
```
