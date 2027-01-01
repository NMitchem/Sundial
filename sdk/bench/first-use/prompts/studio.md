A photo studio rents one room. Times are minutes after midnight. After each booking the room needs `cleaningMinutes` before the next one can start. Each booking pays `fee` if it goes ahead. Bookings in `confirmed` must go ahead. The studio picks the rest to earn the most in total.

Then a client insists on the booking in `mustHave`. Any confirmed booking that can't share the day with it has to be released, and no other confirmed booking may be. Released bookings don't come back. Work out which ones those are and the best day that's left.

Separately, `request.bookings` names two bookings. Going back to the day before the client insisted, could both of them go ahead alongside everything in `confirmed`, and what is the most the day could earn if they did?

Print:

```
{
  "before": { "bookings": ["<id>", ...], "fee": <total> },                             // the best day, before the client insisted
  "after": { "released": ["<id>", ...], "bookings": ["<id>", ...], "fee": <total> },   // the best day with mustHave
  "request": { "possible": true or false, "fee": <total> or null }
}
```
