/** Write one child-process resource receipt for the keyless benchmark. */

import { writeFileSync } from 'node:fs'

const target = process.env.DSH_BENCHMARK_CHILD_RECEIPT

if (target !== undefined) {
  process.once('exit', () => {
    const usage = process.resourceUsage()
    const receipt = {
      schemaVersion: 1,
      maxRssBytes: usage.maxRSS * 1024,
      cpuUserMs: usage.userCPUTime / 1_000,
      cpuSystemMs: usage.systemCPUTime / 1_000,
      fsRead: usage.fsRead,
      fsWrite: usage.fsWrite,
    }
    writeFileSync(target, `${JSON.stringify(receipt)}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
  })
}
