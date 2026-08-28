# Fastify vs Custom Engine — Benchmark

Fastify (`server.js`, :3000) vs a raw Node `http` server (`customServer.js`, :3001),
both serving the same 10,000-record in-memory dataset, compared with `compare.js`.

## Fairness

**Identical on both servers:**
- `GET /users/:id` — both precompute the full JSON buffer at startup and do a plain
  `Map.get()` at request time. No serialization happens on the hot path for either.
- `POST` / `PATCH` — both build the response with the exact same hand-written
  `serializeUser()` function at request time, then write the raw buffer directly,
  bypassing Fastify's schema serializer.
- `DELETE` — both do a live `JSON.stringify` through their own reply path.
- Bench harness — same op counts (2,500 CREATE/READ/UPDATE/DELETE per run),
  same concurrency (100), same warmup (250 ops/type, once per server), and
  `compare.js` alternates which server runs first each round.
- Both call `socket.setNoDelay(true)`.

**Not equal — and shouldn't be "fixed":**
- Fastify routes go through its `onRequest`/`onResponse` hook lifecycle;
  `customServer.js` calls its timing function directly.
- Fastify handlers are `async`; the raw server uses plain callbacks.

These two are the actual cost of using Fastify instead of bare `http` — removing
them would stop this from being a Fastify benchmark at all.

## Results

4 independent sessions, Node v22.22.2, Apple M2, 50 runs/session, 10,000
requests/run, concurrency 100 — **200 timed runs, 2,000,000 requests total.**

| Engine          | Mean Wall (ms) | Median Wall (ms) | StdDev Wall (ms) | Mean Req (ms) | Median Req (ms) |
|-----------------|----------------|-------------------|-------------------|----------------|-------------------|
| Fastify (fair)  | 686.74         | 681.40            | 23.25             | 4.1151         | 4.0702            |
| Custom Engine   | 678.00         | 675.29            | 26.78             | 4.0963         | 4.0590            |

**Mean difference: ~1.27% wall-clock, ~0.46% per-request, in Custom Engine's favor.
Median difference: ~0.90%.**

### Per-operation (mean, ms/req, averaged across all 4 sessions)

| Operation      | Fastify | Custom | Diff   | Faster  |
|----------------|---------|--------|--------|---------|
| CREATE (POST)  | 5.3315  | 5.3020 | 0.55%  | Custom  |
| READ (GET)     | 2.8696  | 2.9754 | -3.68% | Fastify |
| UPDATE (PATCH) | 5.2989  | 5.1769 | 2.30%  | Custom  |
| DELETE         | 2.9602  | 2.9308 | 0.99%  | Custom  |

**The READ result is the one real, repeatable pattern here** — Fastify was faster on
GET in all 4 sessions (-4.6%, -3.6%, -3.7%, -2.8%), despite both servers doing
identical precomputed-buffer lookups on that path. Custom Engine's edge is entirely
in CREATE/UPDATE/DELETE, where it wins in every session but one (session 3's CREATE
was a coin flip, -1.98% to Fastify).

### Noise

StdDev on wall-clock (23-27ms) is 2-3x the mean difference between engines (~9ms).
Individual runs occasionally spike (e.g. one Fastify run hit 887ms against a ~680ms
baseline) — almost certainly GC or OS scheduling on the Mac, not a repeatable
framework cost. Treat any single run's number as noisy; the 200-run aggregate above
is the number that means something.

## What to expect

Custom Engine wins overall by a small, consistent margin (~1-1.3% mean wall-clock),
driven by CREATE/UPDATE/DELETE. Fastify is actually faster on plain reads. This is a
real but modest result — evidence of Fastify's routing/hook overhead on
write-adjacent paths, not a wholesale performance gap.

## Setup

```bash
npm i
# Terminal 1
npm start            # Fastify on :3000
# Terminal 2
npm run start:custom # Custom engine on :3001
# Terminal 3
npm run compare
```