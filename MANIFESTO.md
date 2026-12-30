# The Sundial Manifesto

**Intelligence is becoming abundant. Understanding the consequences of a decision remains expensive.**

## 1. Intelligence is becoming abundant

Jo calls in sick. An agent reads the rota and suggests Alex for the door. Alex qualifies and costs 20 more than Jo.

Alex is already at the desk.

Bea can take the desk for 5 more. Now we have an answer we can use. Two people have to agree, both posts stay covered, and the change costs 25. If nobody else can move, there is no answer.

The agent had the right name on its first try. It was missing most of the decision.

[Run that example locally.](docs/GUIDE.md)

## 2. Every decision eliminates possibilities

Suppose two jobs can only be done by Ana or Bo. A third job can be done by any of Ana, Bo or Cy. A perfectly ordinary autocomplete offers three names for the third job. Two of them make the rest of the work impossible.

A better autocomplete offers Cy. Behind that one suggestion is a plan for everybody. Change a qualification and the menu changes immediately.

This is a different way to use optimization. The user may never ask the computer to choose for them. They may spend the entire interaction asking which choices are still theirs.

## 3. Optimization belongs inside the execution loop

We run a filter every time a user types. Imagine having to submit a job, wait for a result and inspect a report to find out which rows match. Entire categories of interface would never get built.

Today we accept that arrangement for many decisions with consequences. We optimize a schedule overnight and leave the person on duty to repair it by hand.

Put the computation where the decision happens. While a dispatcher weighs a replacement, show what else moves. While a designer drags a budget, redistribute thousands of allocations. While an agent assembles a plan, tell it the price of its next commitment.

## 4. Agents are the primary consumers

Assume software writes the integration, operates it and reads the answer. Give it names it can carry back to the application, a schema it can inspect, costs in the units it supplied and a failure it can act on. Give it a small example it can replay without an account.

An agent should be able to discover that its model is wrong. If it asks for a plan that needs two people and supplies only one, show the shortage. If the model omits a rest rule entirely, the checker has no way to recover it. Keep the original requirements close enough to test the translation.

The person affected by a decision should be able to follow the same evidence.

## 5. The marginal question should be almost free

The first question pays to understand the problem. The next thousand usually concern the same people, resources and rules. We should be embarrassed by how often we throw that work away.

Keep what remains true. A worker disappeared. A budget moved by one. A price crossed the point where a different plan wins. Find what the edit invalidates, reuse the rest and check the answer again.

This is what we admire about [Jev](https://typesafe.ai). Make one useful operation sufficiently fast, cheap and reliable and people start putting it in places where they would never have budgeted for it. We want that experience for mathematical questions, on the machine already running the application.

## 6. Mathematical guarantees are part of the interface

A plan shows that something is possible. A bound tells us how much better we might have done. A contradiction can tell us why a request fails. Each earns a different claim.

If a solver runs out of time, the honest answer may be “here is a plan worth 90, nothing can exceed 94, and we don't know the optimum.” If a method works to a tolerance, name the tolerance and measure the residuals on the answer that leaves the machine.

No amount of numerical accuracy tells us whether Bea will say yes. We want to know when that uncertainty matters enough to call her.

## 7. The machine should discover the algorithm

A program hands us a forest of yes-or-no choices. Somewhere inside it are workers on one side, posts on the other and a price on every allowed edge. An entire integer program can sometimes be solved by matching.

Imagine a compiler that can show why the reduction is valid, notice which edges changed, choose a processor, recover the answer in the caller's vocabulary and hand it to a separate checker. Add a rule that breaks the reduction and the shortcut disappears.

Sundial began with a million-variable problem running in a browser on a GPU. Some of its most useful answers today fit in a few loops on a CPU. We want the machine to earn each choice of algorithm and hardware on the actual work.

## 8. What we refuse to build

We won't make a remote service a prerequisite for asking a local question. We won't turn a cost into a confidence score. We won't quietly drop a constraint to meet a frame deadline. We won't call a repair minimal without saying what we counted and what was allowed to change.

And we won't claim success because an impressive demonstration works on a problem we chose ourselves.

## 9. The wager

**An autonomous agent can take a previously unseen operational problem, express it through Sundial, continuously evaluate alternatives and produce decisions whose feasibility and quality an independent party can verify.**

Give another agent the best conventional tools for the same job. Let someone else choose the problems, change the facts halfway through and judge the answers. Count the time it took to build the integration, the mistakes, the compute and the cost of the decisions themselves. Publish the losses.

The most interesting outcome is a new habit. Before an agent gives up on an outcome, it asks the machine what would have to change to make it possible. And before it asks a human to make that change, it can show exactly what the change would buy.

[The plan](PLAN.md) · [The design](DESIGN.md) · [The evidence so far](docs/BENCH.md)
