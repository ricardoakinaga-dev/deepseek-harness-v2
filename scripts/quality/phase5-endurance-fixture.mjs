/**
 * Version-one process-protocol fixture used by phase5-endurance.ts.
 * It performs no provider, network, credential, or repository operation.
 */

const VERSION = 1
let input = ''
let responseCounter = 0

function send(frame) {
  process.stdout.write(`${JSON.stringify(frame)}\n`)
}

function respond(requestId, result) {
  send({
    version: VERSION,
    kind: 'response',
    id: `phase5-response-${++responseCounter}`,
    requestId,
    ok: true,
    result,
  })
}

function fail(requestId, code, message) {
  send({
    version: VERSION,
    kind: 'response',
    id: `phase5-response-${++responseCounter}`,
    requestId,
    ok: false,
    error: { code, message },
  })
}

function handle(frame) {
  if (frame.kind === 'hello') {
    send({ version: VERSION, kind: 'hello-ack', id: 'phase5-hello-ack', requestId: frame.id })
    return
  }
  if (frame.kind === 'cancel') return
  if (frame.kind === 'shutdown') {
    process.exit(0)
    return
  }
  if (frame.kind !== 'request') return
  if (frame.method !== 'step') {
    fail(frame.id, 'unknown-method', 'phase5 endurance fixture only supports step')
    return
  }
  const payload = frame.payload
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    fail(frame.id, 'invalid-payload', 'phase5 endurance step payload must be an object')
    return
  }
  respond(frame.id, { accepted: true, sequence: payload.sequence, sessionId: payload.sessionId })
}

process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  input += chunk
  let newline = input.indexOf('\n')
  while (newline >= 0) {
    const line = input.slice(0, newline).replace(/\r$/u, '')
    input = input.slice(newline + 1)
    if (line.length > 0) {
      try {
        handle(JSON.parse(line))
      } catch {
        process.stderr.write('phase5 fixture rejected malformed JSON\n')
      }
    }
    newline = input.indexOf('\n')
  }
})
