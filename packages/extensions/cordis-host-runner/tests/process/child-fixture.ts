/**
 * Real child used by the process-supervisor specs. Each mode speaks the
 * version-one wire format except the deliberate malformed and oversized
 * output modes; all marker paths are supplied by the suite's temp directory.
 * @module cordis-host-runner/tests/process/child-fixture
 */

import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import {
  ProcessFrameDecoder, PROCESS_PROTOCOL_VERSION, encodeProcessFrame,
} from '../../src/process/protocol.ts'
import type { JsonValue, ProcessFrame, ProcessRequestFrame } from '../../src/process/protocol.ts'

const mode = process.argv[2] ?? 'echo'
const markerPath = process.argv[3]
const fixtureLimits = { maxFrameBytes: 1024 * 1024, maxMessageBytes: 1024 * 1024 } as const
const decoder = new ProcessFrameDecoder(fixtureLimits)
let handshaken = false

function writeFrame(frame: ProcessFrame): void {
  process.stdout.write(encodeProcessFrame(frame, fixtureLimits))
}

function writeRaw(value: unknown): void {
  process.stdout.write(JSON.stringify(value) + '\n')
}

function response(requestId: string, result: JsonValue, id = 'response-1'): void {
  writeFrame({
    version: PROCESS_PROTOCOL_VERSION,
    kind: 'response',
    id,
    requestId,
    ok: true,
    result,
  })
}

function failure(requestId: string): void {
  writeFrame({
    version: PROCESS_PROTOCOL_VERSION,
    kind: 'response',
    id: 'response-1',
    requestId,
    ok: false,
    error: { code: 'fixture-failure', message: 'fixture rejected the request' },
  })
}

function descendant(): void {
  if (markerPath === undefined) throw new Error('descendant mode needs a temp marker path')
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 60000)'], { stdio: 'ignore' })
  if (child.pid === undefined) throw new Error('descendant did not receive a pid')
  writeFileSync(markerPath, String(child.pid))
}

function onRequest(frame: ProcessRequestFrame): void {
  if (mode === 'hang' || mode === 'cancel-marker') return
  if (mode === 'unknown-id') {
    response('unknown-request-id', null)
    return
  }
  if (mode === 'duplicate') {
    const duplicate = {
      version: PROCESS_PROTOCOL_VERSION,
      kind: 'response' as const,
      id: 'duplicate-response',
      requestId: frame.id,
      ok: true as const,
      result: frame.payload,
    }
    writeFrame(duplicate)
    writeFrame(duplicate)
    return
  }
  if (mode === 'late') {
    response(frame.id, frame.payload, 'first-response')
    setTimeout(() => { response(frame.id, null, 'late-response') }, 20)
    return
  }
  if (mode === 'oversized-message') {
    response(frame.id, 'x'.repeat(512))
    return
  }
  if (mode === 'remote-error') {
    failure(frame.id)
    return
  }
  if (mode === 'env') {
    response(frame.id, {
      ambientToken: process.env.PROCESS_IPC_SECRET_TOKEN ?? null,
      harnessVariable: process.env.DSH_PROCESS_IPC_LEAK ?? null,
      explicitValue: process.env.PROCESS_IPC_EXPLICIT ?? null,
    })
    return
  }
  if (mode === 'descendant') {
    response(frame.id, frame.payload)
    return
  }
  response(frame.id, frame.payload)
}

function onFrame(frame: ProcessFrame): void {
  if (!handshaken) {
    if (frame.kind !== 'hello') {
      process.stderr.write('request arrived before handshake\n')
      process.exitCode = 65
      return
    }
    if (mode === 'malformed') {
      process.stdout.write('{"version":1,"kind":\n')
      return
    }
    if (mode === 'unknown-version') {
      writeRaw({ version: 99, kind: 'hello-ack', id: 'unsupported', requestId: frame.id })
      return
    }
    if (mode === 'oversized-frame') {
      writeRaw({ version: 1, kind: 'hello-ack', id: 'x'.repeat(2048), requestId: frame.id })
      return
    }
    writeFrame({
      version: PROCESS_PROTOCOL_VERSION,
      kind: 'hello-ack',
      id: 'hello-ack-1',
      requestId: frame.id,
    })
    handshaken = true
    if (mode === 'crash') {
      process.stderr.write('panic API_TOKEN=fixture-secret-value\n')
      setTimeout(() => { process.exit(23) }, 20)
    } else if (mode === 'exit') {
      setTimeout(() => { process.exit(0) }, 20)
    } else if (mode === 'descendant') {
      descendant()
    }
    return
  }
  if (frame.kind === 'shutdown') {
    process.exit(0)
    return
  }
  if (frame.kind === 'cancel') {
    if (mode === 'cancel-marker' && markerPath !== undefined) writeFileSync(markerPath, 'cancelled')
    return
  }
  if (frame.kind !== 'request') {
    process.stderr.write('unexpected parent frame\n')
    process.exitCode = 66
    return
  }
  onRequest(frame)
}

process.stdin.on('data', (chunk: Buffer) => {
  try {
    for (const frame of decoder.push(chunk)) onFrame(frame)
  } catch {
    process.stderr.write('fixture could not decode parent frame\n')
    process.exitCode = 67
  }
})

process.stdin.on('end', () => {
  try {
    decoder.finish()
  } catch {
    process.stderr.write('fixture received a partial parent frame\n')
    process.exitCode = 68
  }
})
