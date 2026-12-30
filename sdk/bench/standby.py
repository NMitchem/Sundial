"""Pure Python reference for the positive-premium standby microbenchmark."""
import sys
import time


def price(edges, n, width, moves):
    prev = [-1] * n + [0] * (width - n)
    for _ in range(moves + 1):
        nxt = prev.copy()
        for i, row in enumerate(edges):
            best = -1
            for step, rest in zip(row, prev):
                if step >= 0 and rest >= 0:
                    cost = step + rest
                    if best < 0 or cost < best:
                        best = cost
            nxt[i] = best
        prev = nxt
    return prev


n, width, moves, rounds, *values = map(int, sys.stdin.buffer.read().split())
assert len(values) == n * width and all(-1 <= x <= 2147483647 // n for x in values)
rows = [values[i:i+width] for i in range(0, len(values), width)]
if rounds:
    times = []
    for _ in range(rounds + 25):
        start = time.perf_counter_ns()
        price(rows, n, width, moves)
        times.append(time.perf_counter_ns() - start)
    print(times[25:])
print(price(rows, n, width, moves))
