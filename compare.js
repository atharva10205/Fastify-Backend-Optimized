const TOTAL_OPS_PER_RUN = 10000        
const OPS_PER_TYPE = TOTAL_OPS_PER_RUN / 4 
const CONCURRENCY = 100
const WARMUP_OPS_PER_TYPE = 250       
const TOTAL_RUNS = 50

let idSeed = 0
function nextPayload() {
  idSeed += 1
  return {
    name: `Bench User ${idSeed}`,
    email: `bench.user.${idSeed}@example.com`,
    age: 20 + (idSeed % 50),
    city: 'Mumbai'
  }
}

async function runBatched(count, concurrency, fn) {
  const times = new Array(count)
  for (let i = 0; i < count; i += concurrency) {
    const end = Math.min(i + concurrency, count)
    const batch = []
    for (let j = i; j < end; j++) {
      batch.push(
        (async () => {
          const start = performance.now()
          await fn(j)
          times[j] = performance.now() - start
        })()
      )
    }
    await Promise.all(batch)
  }
  return times
}

async function createBatch(baseUrl, count) {
  const ids = new Array(count)
  const times = await runBatched(count, CONCURRENCY, async (j) => {
    const res = await fetch(`${baseUrl}/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nextPayload())
    })
    const data = await res.json()
    ids[j] = data.id
  })
  return { times, ids }
}

async function readBatch(baseUrl, ids) {
  return runBatched(ids.length, CONCURRENCY, async (j) => {
    const res = await fetch(`${baseUrl}/users/${ids[j]}`)
    await res.json()
  })
}

async function updateBatch(baseUrl, ids) {
  return runBatched(ids.length, CONCURRENCY, async (j) => {
    const res = await fetch(`${baseUrl}/users/${ids[j]}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ age: 30 + (j % 40) })
    })
    await res.json()
  })
}

async function deleteBatch(baseUrl, ids) {
  return runBatched(ids.length, CONCURRENCY, async (j) => {
    const res = await fetch(`${baseUrl}/users/${ids[j]}`, { method: 'DELETE' })
    await res.json()
  })
}

async function lifecycle(baseUrl, opsPerType) {
  const { times: createTimes, ids } = await createBatch(baseUrl, opsPerType)
  const readTimes = await readBatch(baseUrl, ids)
  const updateTimes = await updateBatch(baseUrl, ids)
  const deleteTimes = await deleteBatch(baseUrl, ids) // cleans up after itself
  return { createTimes, readTimes, updateTimes, deleteTimes }
}

async function warmup(baseUrl) {
  await lifecycle(baseUrl, WARMUP_OPS_PER_TYPE)
}

function average(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid]
}

function stddev(values) {
  const avg = average(values)
  const variance = average(values.map(v => (v - avg) ** 2))
  return Math.sqrt(variance)
}

async function benchmark(baseUrl, label, runNumber) {
  const overallStart = performance.now()
  const { createTimes, readTimes, updateTimes, deleteTimes } = await lifecycle(baseUrl, OPS_PER_TYPE)
  const overallEnd = performance.now()

  const wallClockMs = overallEnd - overallStart
  const allTimes = [...createTimes, ...readTimes, ...updateTimes, ...deleteTimes]
  const avgRequestTime = average(allTimes)

  let serverStats = null
  try {
    const statsRes = await fetch(`${baseUrl}/stats`)
    serverStats = await statsRes.json()
  } catch { }

  console.log(
    `[${runNumber}/${TOTAL_RUNS}] ${label.padEnd(16)} ` +
    `wall=${wallClockMs.toFixed(1)}ms avg=${avgRequestTime.toFixed(3)}ms ` +
    `(C=${average(createTimes).toFixed(2)} R=${average(readTimes).toFixed(2)} ` +
    `U=${average(updateTimes).toFixed(2)} D=${average(deleteTimes).toFixed(2)})`
  )

  return {
    label,
    runNumber,
    wallClockMs,
    avgRequestTime,
    serverStats,
    createAvg: average(createTimes),
    readAvg: average(readTimes),
    updateAvg: average(updateTimes),
    deleteAvg: average(deleteTimes)
  }
}

function opSummary(fastifyRuns, customRuns, key, label) {
  const f = fastifyRuns.map(r => r[key])
  const c = customRuns.map(r => r[key])
  const fastifyMean = average(f)
  const customMean = average(c)
  const diffPct = ((fastifyMean - customMean) / fastifyMean) * 100
  return {
    Operation: label,
    'Fastify Mean (ms)': fastifyMean.toFixed(4),
    'Custom Mean (ms)': customMean.toFixed(4),
    'Diff %': `${diffPct.toFixed(2)}%`,
    Faster: fastifyMean < customMean ? 'Fastify' : 'Custom'
  }
}

async function run() {
  const fastifyRuns = []
  const customRuns = []

  console.log(`\n🚀 Starting ${TOTAL_RUNS} benchmark runs (full CRUD)`)
  console.log(`📦 Per run: ${OPS_PER_TYPE} CREATE + ${OPS_PER_TYPE} READ + ${OPS_PER_TYPE} UPDATE + ${OPS_PER_TYPE} DELETE = ${TOTAL_OPS_PER_RUN} requests`)
  console.log(`⚡ Concurrency: ${CONCURRENCY}`)
  console.log(`🔥 Warmup ops per type: ${WARMUP_OPS_PER_TYPE} (once per server, not per run)\n`)

  console.log('Warming up Fastify...')
  await warmup('http://localhost:3000')
  console.log('Warming up Custom Engine...')
  await warmup('http://localhost:3001')
  console.log('Warmup done. Starting timed runs.\n')

  for (let runNumber = 1; runNumber <= TOTAL_RUNS; runNumber++) {
    if (runNumber % 2 === 1) {
      const fastify = await benchmark('http://localhost:3000', 'Fastify (fair)', runNumber)
      const custom = await benchmark('http://localhost:3001', 'Custom Engine', runNumber)
      fastifyRuns.push(fastify)
      customRuns.push(custom)
    } else {
      const custom = await benchmark('http://localhost:3001', 'Custom Engine', runNumber)
      const fastify = await benchmark('http://localhost:3000', 'Fastify (fair)', runNumber)
      customRuns.push(custom)
      fastifyRuns.push(fastify)
    }
  }

  const fastifyWall = fastifyRuns.map(r => r.wallClockMs)
  const customWall = customRuns.map(r => r.wallClockMs)
  const fastifyReq = fastifyRuns.map(r => r.avgRequestTime)
  const customReq = customRuns.map(r => r.avgRequestTime)

  console.log('\n\n==============================================')
  console.log(`       📊 ${TOTAL_RUNS}-RUN BENCHMARK SUMMARY (ALL CRUD OPS)`)
  console.log('==============================================')

  console.table([
    {
      Engine: 'Fastify (fair)',
      'Mean Wall (ms)': average(fastifyWall).toFixed(2),
      'Median Wall (ms)': median(fastifyWall).toFixed(2),
      'StdDev Wall (ms)': stddev(fastifyWall).toFixed(2),
      'Mean Req (ms)': average(fastifyReq).toFixed(4),
      'Median Req (ms)': median(fastifyReq).toFixed(4)
    },
    {
      Engine: 'Custom Engine',
      'Mean Wall (ms)': average(customWall).toFixed(2),
      'Median Wall (ms)': median(customWall).toFixed(2),
      'StdDev Wall (ms)': stddev(customWall).toFixed(2),
      'Mean Req (ms)': average(customReq).toFixed(4),
      'Median Req (ms)': median(customReq).toFixed(4)
    }
  ])

  console.log('\n==============================================')
  console.log('     📊 PER-OPERATION MEAN LATENCY (ms/req)')
  console.log('==============================================')

  const perOpRows = [
    opSummary(fastifyRuns, customRuns, 'createAvg', 'CREATE (POST)'),
    opSummary(fastifyRuns, customRuns, 'readAvg', 'READ (GET)'),
    opSummary(fastifyRuns, customRuns, 'updateAvg', 'UPDATE (PATCH)'),
    opSummary(fastifyRuns, customRuns, 'deleteAvg', 'DELETE')
  ]
  console.table(perOpRows)

  const fastifyOpWins = perOpRows.filter(r => r.Faster === 'Fastify').length
  const customOpWins = perOpRows.filter(r => r.Faster === 'Custom').length

  const fastifyAvgWallClock = average(fastifyWall)
  const customAvgWallClock = average(customWall)
  const fastifyAvgRequest = average(fastifyReq)
  const customAvgRequest = average(customReq)

  const wallClockDifference =
    ((fastifyAvgWallClock - customAvgWallClock) / fastifyAvgWallClock) * 100
  const requestDifference =
    ((fastifyAvgRequest - customAvgRequest) / fastifyAvgRequest) * 100
  const medianWallDifference =
    ((median(fastifyWall) - median(customWall)) / median(fastifyWall)) * 100

  console.log('\n==============================================')
  console.log('              🏆 FINAL RESULT')
  console.log('==============================================')
  console.log(`Fastify mean wall-clock:  ${fastifyAvgWallClock.toFixed(2)} ms (median ${median(fastifyWall).toFixed(2)} ms, σ ${stddev(fastifyWall).toFixed(2)} ms)`)
  console.log(`Custom mean wall-clock:   ${customAvgWallClock.toFixed(2)} ms (median ${median(customWall).toFixed(2)} ms, σ ${stddev(customWall).toFixed(2)} ms)`)
  console.log(`Mean wall-clock diff:     ${wallClockDifference.toFixed(2)}%`)
  console.log(`Median wall-clock diff:   ${medianWallDifference.toFixed(2)}%`)
  console.log('')
  console.log(`Fastify mean request:     ${fastifyAvgRequest.toFixed(4)} ms`)
  console.log(`Custom mean request:      ${customAvgRequest.toFixed(4)} ms`)
  console.log(`Request-time difference:  ${requestDifference.toFixed(2)}%`)
  console.log('')
  console.log(`Per-operation scoreboard: Fastify faster on ${fastifyOpWins}/4 ops, Custom Engine faster on ${customOpWins}/4 ops.`)
  console.log('')
  console.log(
    `Note: with σ this size relative to the mean difference, a few % either\n` +
    `way is within normal noise — see README for details.`
  )
}

run().catch((err) => {
  console.error('❌ Comparison failed:', err)
})