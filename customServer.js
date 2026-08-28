import http from 'node:http'
import { generateUsers } from './data/generateData.js'

const PORT = 3001

const users = generateUsers(10000)
const usersById = new Map()
const idToIndex = new Map()
const usersJsonById = new Map()

function serializeUser(user) {
  return '{"id":' + user.id +
    ',"name":' + JSON.stringify(user.name) +
    ',"email":' + (user.email === null ? 'null' : JSON.stringify(user.email)) +
    ',"age":' + (user.age === null ? 'null' : user.age) +
    ',"city":' + (user.city === null ? 'null' : JSON.stringify(user.city)) + '}'
}

function buildUserEntry(user) {
  const body = Buffer.from(serializeUser(user))
  return {
    body,
    headers: ['Content-Type', 'application/json', 'Content-Length', body.length]
  }
}

for (let i = 0; i < users.length; i++) {
  usersById.set(users[i].id, users[i])
  idToIndex.set(users[i].id, i)
  usersJsonById.set(users[i].id, buildUserEntry(users[i]))
}

let nextId = users.length + 1

console.log(`📦 [Custom Engine] Generated ${users.length} local user records`)

const stats = {
  totalRequests: 0,
  totalTimeMs: 0,
  minTimeMs: Infinity,
  maxTimeMs: 0
}

const LOG_EVERY_N_REQUESTS = 500

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data)
  res.writeHead(statusCode, ['Content-Type', 'application/json', 'Content-Length', Buffer.byteLength(body)])
  res.end(body)
}

const USER_NOT_FOUND = Buffer.from(JSON.stringify({ error: 'User not found' }))
const NOT_FOUND = Buffer.from(JSON.stringify({ error: 'Not found' }))
const USER_NOT_FOUND_HEADERS = ['Content-Type', 'application/json', 'Content-Length', String(USER_NOT_FOUND.length)]
const NOT_FOUND_HEADERS = ['Content-Type', 'application/json', 'Content-Length', String(NOT_FOUND.length)]

function sendBuffer(res, statusCode, buf, headers) {
  res.writeHead(statusCode, headers)
  res.end(buf)
}

function parseUserId(pathname, start) {
  const len = pathname.length
  if (len <= start || len - start > 15) return -1

  let id = 0
  for (let i = start; i < len; i++) {
    const c = pathname.charCodeAt(i)
    if (c < 48 || c > 57) return -1
    id = id * 10 + (c - 48)
  }
  return id
}

function readBody(req, callback) {
  const chunks = []
  req.on('data', (chunk) => chunks.push(chunk))
  req.on('end', () => {
    if (chunks.length === 0) return callback(null, {})
    try {
      const raw = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks)
      callback(null, JSON.parse(raw.toString()))
    } catch (err) {
      callback(err)
    }
  })
  req.on('error', callback)
}

function finish(startTime) {
  const durationMs = Number(process.hrtime.bigint() - startTime) / 1e6

  stats.totalRequests += 1
  stats.totalTimeMs += durationMs
  if (durationMs < stats.minTimeMs) stats.minTimeMs = durationMs
  if (durationMs > stats.maxTimeMs) stats.maxTimeMs = durationMs

  if (stats.totalRequests % LOG_EVERY_N_REQUESTS === 0) {
    const avgTimeMs = stats.totalTimeMs / stats.totalRequests
  }
}

const server = http.createServer((req, res) => {
  const startTime = process.hrtime.bigint()

  const qIndex = req.url.indexOf('?')
  const pathname = qIndex === -1 ? req.url : req.url.slice(0, qIndex)
  const method = req.method

  if (pathname.startsWith('/users')) {
    const tail = pathname.length - 6

    if (tail === 0) {
      if (method === 'GET') {
        const searchParams = qIndex === -1 ? null : new URLSearchParams(req.url.slice(qIndex + 1))
        let page = Number(searchParams?.get('page')) || 1
        let limit = Number(searchParams?.get('limit')) || 50
        if (page < 1) page = 1
        if (limit < 1) limit = 1
        if (limit > 500) limit = 500
        const start = (page - 1) * limit
        const end = start + limit
        sendJson(res, 200, {
          page, limit, total: users.length,
          totalPages: Math.ceil(users.length / limit),
          data: users.slice(start, end)
        })
        return finish(startTime)
      }

      if (method === 'POST') {
        readBody(req, (err, body) => {
          if (err) {
            sendJson(res, 400, { error: 'Invalid request body' })
            return finish(startTime)
          }
          const newUser = {
            id: nextId++,
            name: body.name,
            email: body.email || null,
            age: body.age || null,
            city: body.city || null
          }
          users.push(newUser)
          usersById.set(newUser.id, newUser)
          idToIndex.set(newUser.id, users.length - 1)
          const entry = buildUserEntry(newUser)
          usersJsonById.set(newUser.id, entry)
          sendBuffer(res, 201, entry.body, entry.headers)
          finish(startTime)
        })
        return
      }
    } else if (pathname.charCodeAt(6) === 47 /* '/' */) {
      const id = parseUserId(pathname, 7)

      if (method === 'GET' && id !== -1) {
        const entry = usersJsonById.get(id)
        if (entry === undefined) {
          sendBuffer(res, 404, USER_NOT_FOUND, USER_NOT_FOUND_HEADERS)
          return finish(startTime)
        }
        sendBuffer(res, 200, entry.body, entry.headers)
        return finish(startTime)
      }

      if (method === 'PATCH' && id !== -1) {
        const user = usersById.get(id)
        if (user === undefined) {
          sendBuffer(res, 404, USER_NOT_FOUND, USER_NOT_FOUND_HEADERS)
          return finish(startTime)
        }
        readBody(req, (err, body) => {
          if (err) {
            sendJson(res, 400, { error: 'Invalid request body' })
            return finish(startTime)
          }
          if (body.name !== undefined) user.name = body.name
          if (body.email !== undefined) user.email = body.email
          if (body.age !== undefined) user.age = body.age
          if (body.city !== undefined) user.city = body.city
          const entry = buildUserEntry(user)
          usersJsonById.set(id, entry)
          sendBuffer(res, 200, entry.body, entry.headers)
          finish(startTime)
        })
        return
      }

      if (method === 'DELETE' && id !== -1) {
        const index = idToIndex.get(id)
        if (index === undefined) {
          sendBuffer(res, 404, USER_NOT_FOUND, USER_NOT_FOUND_HEADERS)
          return finish(startTime)
        }

        users.splice(index, 1)
        usersById.delete(id)
        idToIndex.delete(id)
        usersJsonById.delete(id)
        for (let i = index; i < users.length; i++) {
          idToIndex.set(users[i].id, i)
        }

        sendJson(res, 200, { deleted: true, id })
        return finish(startTime)
      }
    }
  } else if (method === 'GET' && pathname === '/stats') {
    sendJson(res, 200, {
      totalRequests: stats.totalRequests,
      totalTimeMs: Number(stats.totalTimeMs.toFixed(2)),
      avgTimeMs: stats.totalRequests
        ? Number((stats.totalTimeMs / stats.totalRequests).toFixed(2))
        : 0,
      minTimeMs: stats.totalRequests ? Number(stats.minTimeMs.toFixed(2)) : 0,
      maxTimeMs: Number(stats.maxTimeMs.toFixed(2))
    })
    return finish(startTime)
  }

  sendBuffer(res, 404, NOT_FOUND, NOT_FOUND_HEADERS)
  finish(startTime)
})

server.on('connection', (socket) => {
  socket.setNoDelay(true)
})

server.listen(PORT, () => {
  console.log(`🚀 [Custom Engine] Server running at http://localhost:${PORT}`)
})