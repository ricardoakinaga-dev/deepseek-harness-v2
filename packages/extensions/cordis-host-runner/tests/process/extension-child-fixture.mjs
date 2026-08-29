/** Real ESM child used by extension isolation tests; it is never loaded in the host process. */

import { appendFileSync, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createConnection } from 'node:net'

const VERSION = 1
const mode = process.argv[2]
let input = ''
let responseCounter = 0

function send(frame) {
  process.stdout.write(`${JSON.stringify(frame)}\n`)
}

function respond(requestId, result) {
  send({
    version: VERSION,
    kind: 'response',
    id: `fixture-response-${++responseCounter}`,
    requestId,
    ok: true,
    result,
  })
}

function fail(requestId, code, message) {
  send({
    version: VERSION,
    kind: 'response',
    id: `fixture-response-${++responseCounter}`,
    requestId,
    ok: false,
    error: { code, message },
  })
}

function networkProbe(requestId, port) {
  const socket = createConnection({ host: '127.0.0.1', port })
  let settled = false
  const finish = (result) => {
    if (settled) return
    settled = true
    socket.destroy()
    respond(requestId, result)
  }
  socket.once('connect', () => finish({ connected: true }))
  socket.once('error', (error) => finish({ connected: false, code: error.code ?? 'network-error' }))
  socket.setTimeout(500, () => finish({ connected: false, code: 'timeout' }))
}

function spawnDescendant(requestId, marker) {
  const childCode = [
    "import { appendFileSync, writeFileSync } from 'node:fs'",
    `writeFileSync(${JSON.stringify(marker)}, 'alive')`,
    `setInterval(() => appendFileSync(${JSON.stringify(marker)}, 'x'), 20)`,
  ].join(';')
  const child = spawn(process.execPath, ['--input-type=module', '-e', childCode], { stdio: 'ignore' })
  if (child.pid === undefined) {
    fail(requestId, 'descendant-spawn-failed', 'descendant did not receive a process id')
    return
  }
  respond(requestId, { pid: child.pid })
}

function handle(frame) {
  if (frame.kind === 'hello') {
    send({ version: VERSION, kind: 'hello-ack', id: 'fixture-hello-ack', requestId: frame.id })
    if (mode === 'crash') {
      setTimeout(() => {
        process.stderr.write('TOKEN=fixture-secret-value\n')
        process.exit(23)
      }, 25)
    }
    return
  }
  if (frame.kind === 'cancel') return
  if (frame.kind === 'shutdown') {
    process.exit(0)
    return
  }
  if (frame.kind !== 'request') return

  switch (mode) {
    case 'echo':
      respond(frame.id, frame.payload)
      return
    case 'read-file': {
      try {
        respond(frame.id, { ok: true, value: readFileSync(frame.payload.path, 'utf8') })
      } catch (error) {
        fail(frame.id, error.code ?? 'read-failed', 'read was denied by the extension filesystem policy')
      }
      return
    }
    case 'network-probe':
      networkProbe(frame.id, frame.payload.port)
      return
    case 'env':
      respond(frame.id, {
        ambientToken: process.env.EXTENSION_FIXTURE_SECRET_TOKEN ?? null,
        harnessVariable: process.env.DSH_EXTENSION_FIXTURE_LEAK ?? null,
        ambientExtensionValue: process.env.EXTENSION_FIXTURE_AMBIENT ?? null,
        explicitValue: process.env.EXTENSION_FIXTURE_PUBLIC ?? null,
      })
      return
    case 'descendant':
      spawnDescendant(frame.id, frame.payload.marker)
      return
    case 'hang':
      return
    case 'crash':
      return
    default:
      fail(frame.id, 'unknown-fixture-mode', 'fixture mode is not supported')
  }
}

if (mode === 'invalid-frame') {
  process.stdout.write('this is not json\n')
} else {
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => {
    input += chunk
    let newline = input.indexOf('\n')
    while (newline >= 0) {
      const line = input.slice(0, newline).replace(/\r$/u, '')
      input = input.slice(newline + 1)
      if (line.length > 0) handle(JSON.parse(line))
      newline = input.indexOf('\n')
    }
  })
}
