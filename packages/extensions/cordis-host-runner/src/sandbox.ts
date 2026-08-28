/**
 * The `node:vm` sandbox a dynamic package's HOST half evaluates in: a fresh realm whose globals
 * are a tagged write-through console, the `harness` registration helpers, the encoding primitives
 * a bare vm context lacks, and callable traps over the Node APIs the sandbox deliberately
 * withholds. Traps steer filesystem, network, process, and timer work to `ctx.fs`, `ctx.web`,
 * `ctx.bash`, and Cordis timers. Code generation is disabled and host values cross a realm-owned
 * membrane, which closes the ordinary constructor escape paths. This remains cooperative
 * in-process execution, not an OS security boundary: use explicit approval and an OS/process
 * isolation provider for hostile third-party packages.
 *
 * The browser half never reaches this module — it is evaluated by the client-side runner in a
 * closure, with its own facade.
 * @module @deepseek-ai/dsh-cordis-host-runner/sandbox
 */

import { createContext, runInContext, Script } from 'node:vm'
import {
  sandboxDefineTool,
  sandboxRegisterTool,
  type SandboxValueProtector,
} from './guard.ts'

const protections = new WeakMap<object, SandboxValueProtector>()

/** Exact Host closure symbols exposed by the sandbox and guarded Context. */
export const HOST_BUILTIN_INSPECTION = [
  {
    name: 'ctx',
    description: 'Restricted Cordis Context. Optional ctx.get(name) is available for ordinary services; services that reach secrets or external effects require inject and an approved activation.',
    signatures: [
      'ctx.get(name: string): unknown | undefined (sensitive services require inject and approval)',
      'ctx.on(name: string, listener: Function): () => void',
      'ctx.provide(name: string, value: unknown): () => void',
      'ctx.effect(callback: Function, label?: string): () => void',
    ],
  },
  {
    name: 'harness',
    description: 'Host helpers for Package-private Client RPC and model-visible dynamic Tools.',
    signatures: [
      'harness.handle(method: string, handler: (args: JsonValue) => JsonValue | Promise<JsonValue>): () => void',
      'harness.defineTool(definition: ToolDefinition): ToolDefinition',
      'harness.registerTool(ctx: Context, tool: ToolDefinition): () => void',
    ],
  },
  { name: 'console', description: 'Package-tagged Host logging.', signatures: ['console.log(...values): void', 'console.error(...values): void'] },
  { name: 'btoa', description: 'Encode UTF-8 text as base64.', signatures: ['btoa(value: string): string'] },
  { name: 'atob', description: 'Decode base64 as UTF-8 text.', signatures: ['atob(value: string): string'] },
  { name: 'TextEncoder', description: 'Standard UTF-8 encoder constructor.', signatures: ['new TextEncoder()'] },
  { name: 'TextDecoder', description: 'Standard text decoder constructor.', signatures: ['new TextDecoder(label?: string)'] },
] as const

/**
 * A write-through console for one package, tagging every line with the package
 * id. Write-through (host stdout/stderr), NOT buffered into the tool result:
 * a registered listener fires long after the run call returned, and its output
 * must land somewhere the user can see — for a terminal entry point, the host terminal.
 */
function taggedConsole(id: string): Record<'log' | 'info' | 'warn' | 'error' | 'debug', (...args: unknown[]) => void> {
  const tag = `[cordis:${id}]`
  const log = (...args: unknown[]): void => { console.log(tag, ...args) }
  const error = (...args: unknown[]): void => { console.error(tag, ...args) }
  return { log, info: log, warn: log, debug: log, error }
}

/**
 * Patch only VM constructors so `instanceof` accepts both VM values and host values passed as
 * arguments, events, or service results; host intrinsics remain untouched.
 */
const DUAL_REALM_INSTANCEOF_PRELUDE = `
(hostIntrinsics) => {
  'use strict'
  const ordinary = Function.prototype[Symbol.hasInstance]
  for (const name of Object.keys(hostIntrinsics)) {
    const VmCtor = globalThis[name]
    const HostCtor = hostIntrinsics[name]
    if (typeof VmCtor !== 'function' || typeof HostCtor !== 'function') continue
    Object.defineProperty(VmCtor, Symbol.hasInstance, {
      value: (instance) => ordinary.call(VmCtor, instance) || ordinary.call(HostCtor, instance),
      configurable: true,
    })
  }
}
`

/** Run {@link DUAL_REALM_INSTANCEOF_PRELUDE} in a freshly created sandbox, handing it the host intrinsics to pair up. */
function patchDualRealmInstanceof(sandbox: object): void {
  const patch = runInContext(DUAL_REALM_INSTANCEOF_PRELUDE, sandbox) as (intrinsics: Record<string, unknown>) => void
  patch({ Object, Array, Function, Error, TypeError, RangeError, SyntaxError, Promise, RegExp, Date, Map, Set })
}

const TIMER_REDIRECT
  = 'Node timers are unavailable. Use the cordis timer service instead: declare inject: [\'timer\'] on your plugin '
    + 'and call ctx.timeout / ctx.interval after querying Host Service.listService for the exact overloads. '
    + 'Those calls are fiber effects, cleaned up automatically when stopped.'

/**
 * The callable Node APIs the sandbox deliberately disables, each mapped to the
 * cordis alternative its trap error names. Only function-valued globals are
 * trapped; a data-valued global such as `process` stays `undefined`, because a
 * throwing accessor would detonate the common `typeof process` feature probe
 * at resolution time.
 */
const NODE_API_REDIRECTS: Record<string, string> = {
  require:
    'Node modules are unavailable. Use the cordis services on ctx instead — e.g. inject: [\'fs\'] for files, '
    + '[\'web\'] for HTTP, [\'bash\'] for processes; query Service.listService with cordis_inspect_query first.',
  setTimeout: TIMER_REDIRECT,
  setInterval: TIMER_REDIRECT,
  setImmediate: TIMER_REDIRECT,
  clearTimeout: TIMER_REDIRECT,
  clearInterval: TIMER_REDIRECT,
  fetch:
    'Network access goes through the cordis web service: declare inject: [\'web\'] and call ctx.web '
    + '(query Host Service.listService with cordis_inspect_query for its methods).',
}

/** Build the trap functions for {@link NODE_API_REDIRECTS}: calling one throws the redirect. */
function nodeApiTraps(): Record<string, () => never> {
  const traps: Record<string, () => never> = {}
  for (const [name, redirect] of Object.entries(NODE_API_REDIRECTS)) {
    traps[name] = () => {
      throw new Error(`${name} is not available in the dynamic package sandbox — ${redirect}`)
    }
  }
  return traps
}

/**
 * Build the vm context one host half evaluates in: the tagged console, the
 * `harness` registration helpers, the encoding primitives, the Node-API traps,
 * and the dual-realm `instanceof` patch, already `createContext`-ed.
 * @param id - the package id (`dyn-<n>`), used as the console tag and filename stem.
 * @param harnessExtras - per-package `harness` verbs beyond the registration pair (`handle`).
 * @returns the contextified sandbox object to pass to {@link evaluateHostCode}.
 */
export function createSandbox(id: string, harnessExtras: Record<string, unknown> = {}): object {
  const sandbox: Record<string, unknown> = {
    ...nodeApiTraps(),
    console: taggedConsole(id),
    harness: { defineTool: sandboxDefineTool, registerTool: sandboxRegisterTool, ...harnessExtras },
    // Web APIs absent from fresh vm contexts — made available so the model
    // can encode/decode base64 without Buffer (which is also absent). Host
    // closures over Buffer, never Buffer itself.
    btoa: (s: string) => Buffer.from(s, 'utf-8').toString('base64'),
    atob: (s: string) => Buffer.from(s, 'base64').toString('utf-8'),
  }
  createContext(sandbox, { codeGeneration: { strings: false, wasm: false } })
  const protector = createProtector(sandbox)
  protections.set(sandbox, protector)
  for (const [name, value] of Object.entries(sandbox)) {
    if (typeof value === 'function') {
      sandbox[name] = protector.protectFunction(value as (...args: unknown[]) => unknown)
    }
  }
  sandbox.console = protector.protectObject(sandbox.console as object)
  // Rebuild the harness after the protector exists so tool callbacks receive
  // membrane-protected host arguments just like service and event callbacks.
  // `harnessExtras` stays last to preserve the host runner's extension points.
  sandbox.harness = protector.protectObject({
    defineTool: (options: unknown) => sandboxDefineTool(options, protector),
    registerTool: sandboxRegisterTool,
    ...harnessExtras,
  })
  sandbox.btoa = protector.protectFunction(sandbox.btoa as (...args: unknown[]) => unknown)
  sandbox.atob = protector.protectFunction(sandbox.atob as (...args: unknown[]) => unknown)
  const encode = protector.protectFunction((value: unknown): number[] =>
    [...Buffer.from(String(value), 'utf8')])
  const decode = protector.protectFunction((value: unknown): string => {
    if (!ArrayBuffer.isView(value)) throw new TypeError('TextDecoder.decode expects an ArrayBuffer view')
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('utf8')
  })
  const codecFactory = runInContext(`(encode, decode) => {
    class SafeTextEncoder {
      encode(value) { return Uint8Array.from(encode(String(value))) }
    }
    class SafeTextDecoder {
      decode(value) { return decode(value) }
    }
    return { TextEncoder: SafeTextEncoder, TextDecoder: SafeTextDecoder }
  }`, sandbox) as (encode: unknown, decode: unknown) => unknown
  const safeCodecs = codecFactory(encode, decode) as { TextEncoder: unknown; TextDecoder: unknown }
  // The codec classes are realm-owned. Their methods close over only the two
  // already-protected host primitives, so returned byte arrays remain VM data.
  sandbox.TextEncoder = safeCodecs.TextEncoder
  sandbox.TextDecoder = safeCodecs.TextDecoder
  patchDualRealmInstanceof(sandbox)
  return sandbox
}

/**
 * Return the membrane associated with a sandbox created by {@link createSandbox}.
 * @param sandbox - contextified object previously returned by `createSandbox`.
 * @returns the host-value membrane for that sandbox.
 */
export function sandboxValueProtector(sandbox: object): SandboxValueProtector {
  const protector = protections.get(sandbox)
  if (protector === undefined) throw new Error('sandbox was not created by createSandbox')
  return protector
}

function createProtector(sandbox: object): SandboxValueProtector {
  const functionPrototype = runInContext('Function.prototype', sandbox) as object
  const objectPrototype = runInContext('Object.prototype', sandbox) as object
  const arrayPrototype = runInContext('Array.prototype', sandbox) as object
  const functionFactory = runInContext(
    '(invoke) => function (...args) { return invoke(...args) }',
    sandbox,
  ) as (invoke: (...args: unknown[]) => unknown) => (...args: unknown[]) => unknown
  // The contextified global object otherwise retains the host plain-object
  // prototype. Rebase it before any sandbox code can inspect
  // `globalThis.constructor`.
  Object.setPrototypeOf(sandbox, objectPrototype)
  const functions = new WeakMap<(...args: unknown[]) => unknown, (...args: unknown[]) => unknown>()
  const objects = new WeakMap<object, object>()
  function protectFunction(value: (...args: unknown[]) => unknown): (...args: unknown[]) => unknown {
    if (Object.getPrototypeOf(value) === functionPrototype) return value
    const existing = functions.get(value)
    if (existing !== undefined) return existing
    // The wrapper itself must be VM-owned. A host-created function retains a
    // host-realm .prototype object even after its [[Prototype]] is rebased, so
    // value.prototype.constructor.constructor(...) would otherwise recover
    // the host Function constructor through an own property.
    const wrapped = functionFactory((...args: unknown[]): unknown =>
      protectValue(Reflect.apply(value, undefined, args)))
    functions.set(value, wrapped)
    return wrapped
  }
  function protectValue(value: unknown): unknown {
    if (typeof value === 'function') return protectFunction(value as (...args: unknown[]) => unknown)
    if (typeof value === 'object' && value !== null) return protectObject(value)
    return value
  }
  function protectObject(value: object): object {
    const existing = objects.get(value)
    if (existing !== undefined) return existing
    // Always use an extensible VM-realm shadow. Keeping an extensible Host
    // object as the Proxy target would force non-configurable own properties
    // (for example a function's .prototype or an array's length) to expose
    // their raw Host values through Object.getOwnPropertyDescriptor.
    const shadow = Array.isArray(value)
      ? runInContext('[]', sandbox) as object
      : runInContext('({})', sandbox) as object
    if (Array.isArray(value)) {
      Reflect.set(shadow, 'length', value.length)
    }
    const membrane = new Proxy(shadow, {
      get(_target, property) {
        const member = Reflect.get(value, property, value) as unknown
        if (typeof member === 'function') {
          return protectFunction((...args: unknown[]): unknown => Reflect.apply(
            member as (...args: unknown[]) => unknown,
            value,
            args,
          ))
        }
        return protectValue(member)
      },
      getPrototypeOf() { return Array.isArray(value) ? arrayPrototype : objectPrototype },
      has(_target, property) {
        return property in value
      },
      ownKeys(_target) {
        return Reflect.ownKeys(value)
      },
      getOwnPropertyDescriptor(target, property) {
        if (property === 'length' && Array.isArray(value)) return Reflect.getOwnPropertyDescriptor(target, property)
        const descriptor = Reflect.getOwnPropertyDescriptor(value, property)
        if (descriptor === undefined) return undefined
        return {
          enumerable: descriptor.enumerable === true,
          configurable: true,
          writable: true,
          value: protectValue(Reflect.get(value, property, value)),
        }
      },
      set() {
        return false
      },
      defineProperty() {
        return false
      },
      deleteProperty() {
        return false
      },
      setPrototypeOf() {
        return false
      },
    })
    objects.set(value, membrane)
    return membrane
  }
  return { protectFunction, protectObject, protectValue }
}

/**
 * Cross-realm SyntaxError detection: a compile failure inside `runInContext`
 * constructs its error in the SANDBOX realm, so a host `instanceof
 * SyntaxError` is silently false — the `name` property is the realm-safe tag.
 */
function isSyntaxError(error: unknown): error is Error {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'SyntaxError'
}

/**
 * The parse-failure context a vm `SyntaxError` carries: the vm prints the
 * offending source line and a caret before the message, which is exactly what
 * a model needs to self-correct — surface it instead of the bare message.
 * Falls back to `String(error)` when the stack carries no such prelude.
 * @param error - the `SyntaxError` (host- or sandbox-realm) thrown while compiling package code.
 * @returns the stack prefix up to and including the `SyntaxError: …` line.
 */
export function syntaxErrorContext(error: Error): string {
  const lines = (error.stack ?? '').split('\n')
  const messageIndex = lines.findIndex(line => line.startsWith('SyntaxError'))
  if (messageIndex === -1) return String(error)
  return lines.slice(0, messageIndex + 1).join('\n')
}

/**
 * The teaching text one parse failure produces, shared by the define-time
 * precheck and the run-time evaluation so a model reads the same diagnosis
 * whichever verb caught it.
 * @param half - which half failed to parse, named as the define argument that carried it.
 * @param context - the {@link syntaxErrorContext} of the failure.
 * @returns the model-facing error message.
 */
export function parseErrorMessage(half: 'code.host' | 'code.client', context: string): string {
  // Scope the TypeScript heuristic to the OFFENDING line, not the whole code:
  // an ` as ` inside an ordinary description string must not turn a plain
  // syntax error into a misleading remove-annotations message.
  const offendingLine = context.split('\n')[1] ?? ''
  if (/\bas\b/.test(offendingLine)) {
    return `dynamic package \`${half}\` failed to parse:\n${context}\n`
      + 'The sandbox runs plain JavaScript, not TypeScript. Remove type annotations:\n'
      + '  ✗ { type: \'text\' as const, text: x }\n'
      + '  ✓ { type: \'text\', text: x }'
  }
  return `dynamic package \`${half}\` failed to parse:\n${context}\n`
    + 'Note: it runs as the BODY of an async function (line numbers are offset by the 1-line wrapper). '
    + 'Check bracket balance — ending the returned plugin object with `});` closes a call that was never opened; '
    + 'a plain `return { … }` ends with `}` (an optional `;`), never `)`.'
}

/**
 * Parse one half's source without running it: the define-time precheck that
 * keeps unparseable code out of the registry, so a model fixes it and defines
 * again instead of discovering the failure at run time. `new Function` is the
 * gate — hosts without a real `node:vm` (the browser worker) still refuse
 * unparseable code — and `vm.Script` is only the best-effort prettifier: on a
 * Node host its failure carries the source-line-and-caret prelude the
 * teaching text builds on, and where the vm is a stub the message stays bare.
 * The two parsers' syntax faces differ at the margin (`new.target` parses in
 * a function body but not at the vm wrapper's top level), an accepted cost of
 * a vm-free gate; and under a page CSP without `'unsafe-eval'`, `new Function`
 * throws `EvalError`, which propagates unwrapped.
 * @param code - the model-written function body.
 * @param half - which define argument carried it, for the error text.
 * @throws when the body does not parse, with the offending line and a teaching hint.
 */
export function precheckCode(code: string, half: 'code.host' | 'code.client'): void {
  const wrapped = `(async () => {\n${code}\n})()`
  try {
    // Compile-only: constructing the function parses the source and runs nothing.
    // oxlint-disable-next-line typescript/no-implied-eval -- parse gate over model-written code; nothing is invoked
    new Function(wrapped)
  } catch (error) {
    if (!isSyntaxError(error)) throw error
    throw new Error(parseErrorMessage(half, prettyParseContext(wrapped, half, error)))
  }
}

/**
 * Best-effort vm recompile of a body `new Function` already refused, for the
 * source-line-and-caret prelude only.
 * @param wrapped - the wrapped source that failed to parse.
 * @param half - which define argument carried it, for the vm filename.
 * @param refusal - the gate's own `SyntaxError`, the fallback context source.
 * @returns the vm prelude when a real vm produced one, else the bare refusal.
 */
function prettyParseContext(wrapped: string, half: 'code.host' | 'code.client', refusal: Error): string {
  try {
    new Script(wrapped, { filename: `cordis-dyn-${half}.js` })
  } catch (vmError) {
    if (isSyntaxError(vmError)) return syntaxErrorContext(vmError)
    // A stubbed vm (the browser worker) refuses Script itself; the gate's
    // error is the only context there is.
  }
  return String(refusal)
}

/**
 * Evaluate a host half as the body of an async function inside the sandbox. `vmTimeoutMs` only
 * bounds the SYNCHRONOUS portion; asynchronous work remains subject to the cooperative Cordis
 * lifecycle. Parse errors include the offending line and a TypeScript-removal or bracket-balance
 * hint. This function does not claim process or OS isolation.
 * @param sandbox - the contextified object from {@link createSandbox}.
 * @param code - the model-written function body; must `return` a plugin.
 * @param id - the package id, used as the vm filename (`cordis-dyn-<id>.js`).
 * @param vmTimeoutMs - the synchronous evaluation bound in milliseconds.
 * @returns whatever the code returned, still un-narrowed (the run lifecycle checks plugin shape).
 */
export async function evaluateHostCode(sandbox: object, code: string, id: string, vmTimeoutMs: number): Promise<unknown> {
  try {
    return await runInContext(
      `(async () => {\n${code}\n})()`,
      sandbox,
      { filename: `cordis-dyn-${id}.js`, timeout: vmTimeoutMs },
    )
  } catch (error) {
    if (!isSyntaxError(error)) throw error
    throw new Error(parseErrorMessage('code.host', syntaxErrorContext(error)))
  }
}
