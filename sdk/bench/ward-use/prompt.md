A hospital ward publishes a staff roster for a number of days. Day 0 is a Monday. `roster[name]` lists each person's shift for every day, with null for a day off. These rules always hold:

- A person works at most one shift a day.
- `notAfter[shift]` lists the shifts a person can't work on the day after that shift.
- A person works at most `maxDaysInARow` days in a row, and at most `maxShifts` shifts in this roster. `daysInARowBefore` is how many days in a row they had worked just before day 0, and `lastShiftBefore` is their shift on the last of those days. Both count for the rules above about consecutive days.
- On every day, each shift needs at least `staffNeeded[day][shift]` people.

Then the people in `absent` call out. They can't work on those days. Days before the first absence are already past and can't change. From then on the roster may change, but each change has a price. If a person's day is different from the published roster in any way, it costs their `workdayChange` if they were due to work that day, or their `dayOffChange` if they had the day off. Add `weekendExtra` on a Saturday or Sunday. Days on which a person is absent cost nothing.

Find the cheapest roster that follows every rule. Then the manager goes through the staff one at a time and asks: what's the cheapest roster in which at least one of this person's days is different from the published roster? Days on which they're absent don't count as different. Answer this for every person, with null if there's no such roster.

Separately, `request` asks for the cheapest roster in which that person works that shift on that day, or null if there isn't one.

Print:

```
{
  "repair": { "cost": <total price>, "roster": { "<name>": [<shift or null>, ...], ... } },
  "people": { "<name>": { "cost": <total price>, "roster": { ... } } or null, ... },   // every person
  "request": { "cost": <total price>, "roster": { ... } } or null
}
```

Every `roster` covers everyone and every day. Every price must be the lowest possible. A case can have up to 30 people and 28 days, and the script must finish within 20 seconds on a laptop.
