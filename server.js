import Fastify from 'fastify'
import { generateUsers } from './data/generateData.js'

const fastify = Fastify()

const users = generateUsers(10000)
const usersById = new Map()
const idToIndex = new Map()
const usersJsonById = new Map() 

for (let i = 0; i < users.length; i++) {
  usersById.set(users[i].id, users[i])
  idToIndex.set(users[i].id, i)
  usersJsonById.set(users[i].id, Buffer.from(JSON.stringify(users[i])))
}
let nextId = users.length + 1

console.log(`📦 [Fair Fastify] Generated ${users.length} local user records`)

const stats = {
  totalRequests: 0,
  totalTimeMs: 0,
  minTimeMs: Infinity,
  maxTimeMs: 0
}
function serializeUser(user) {
  return '{"id":' + user.id +
    ',"name":' + JSON.stringify(user.name) +
    ',"email":' + (user.email === null ? 'null' : JSON.stringify(user.email)) +
    ',"age":' + (user.age === null ? 'null' : user.age) +
    ',"city":' + (user.city === null ? 'null' : JSON.stringify(user.city)) + '}'
}

function buildUserEntry(user) {
  return Buffer.from(serializeUser(user))
}

const LOG_EVERY_N_REQUESTS = 500

fastify.addHook('onRequest', async (request) => {
  request.startTime = process.hrtime.bigint()
})

fastify.addHook('onResponse', async (request, reply) => {
  const endTime = process.hrtime.bigint()
  const durationMs = Number(endTime - request.startTime) / 1e6

  stats.totalRequests = stats.totalRequests + 1
  stats.totalTimeMs = stats.totalTimeMs + durationMs

  if (durationMs < stats.minTimeMs) stats.minTimeMs = durationMs
  if (durationMs > stats.maxTimeMs) stats.maxTimeMs = durationMs

  if (stats.totalRequests % LOG_EVERY_N_REQUESTS === 0) {
    const avgTimeMs = stats.totalTimeMs / stats.totalRequests
  }
})

fastify.get('/users/:id', async (request, reply) => {

  const id = Number(request.params.id)
  const json = usersJsonById.get(id)
  if (json === undefined) {
    reply.code(404)
    return { error: 'User not found' }
  }
  
  reply.header('content-type', 'application/json')
  return json
})

fastify.post('/users', async (request, reply) => {
  const newUser = {
    id: nextId++,
    name: request.body.name,
    email: request.body.email || null,
    age: request.body.age || null,
    city: request.body.city || null
  }
  users.push(newUser)
  usersById.set(newUser.id, newUser)
  idToIndex.set(newUser.id, users.length - 1)
  const buf = buildUserEntry(newUser)
  usersJsonById.set(newUser.id, buf)
  reply.code(201).header('content-type', 'application/json').send(buf) 
})

fastify.patch('/users/:id', async (request, reply) => {
  const id = Number(request.params.id)
  const user = usersById.get(id)
  if (user === undefined) {
    reply.code(404)
    return { error: 'User not found' }
  }
  const body = request.body || {}
  if (body.name !== undefined) user.name = body.name
  if (body.email !== undefined) user.email = body.email
  if (body.age !== undefined) user.age = body.age
  if (body.city !== undefined) user.city = body.city
  const buf = buildUserEntry(user)
  usersJsonById.set(id, buf)
  reply.header('content-type', 'application/json').send(buf) 
})

fastify.delete('/users/:id', async (request, reply) => {
  const id = Number(request.params.id)
  const index = idToIndex.get(id)
  if (index === undefined) {
    reply.code(404)
    return { error: 'User not found' }
  }
  users.splice(index, 1)
  usersById.delete(id)
  idToIndex.delete(id)
  usersJsonById.delete(id) 
  for (let i = index; i < users.length; i++) idToIndex.set(users[i].id, i)
  return { deleted: true, id }
})

fastify.get('/stats', async (request, reply) => {
  return {
    totalRequests: stats.totalRequests,
    totalTimeMs: Number(stats.totalTimeMs.toFixed(2)),
    avgTimeMs: stats.totalRequests ? Number((stats.totalTimeMs / stats.totalRequests).toFixed(2)) : 0,
    minTimeMs: stats.totalRequests ? Number(stats.minTimeMs.toFixed(2)) : 0,
    maxTimeMs: Number(stats.maxTimeMs.toFixed(2))
  }
})

fastify.server.on('connection', (socket) => {
  socket.setNoDelay(true)
})

fastify.listen({ port: 3000 }, (err, address) => {
  if (err) { console.error(err); process.exit(1) }
  console.log(`🚀 [Fair Fastify] Server running at ${address}`)
})
