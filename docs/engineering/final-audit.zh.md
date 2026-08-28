# 最终工程审计

[English](final-audit.md) | 中文

本审计覆盖 2026-08-27 DeepSeek Harness 预发布树的 Linux x64 source plane 和 artifact plane，使用 Node 22.23.2 与 pnpm 11.7.0。无 key 路径是可复现基线；带凭据的 provider 行为和 Windows 执行属于单独的验证面。

当前就绪结论是有条件的：以下证据显示无 key 的 Linux release 路径没有已知失败的仓库 gate，但本文的残余限制不允许宣称零风险生产就绪。

## 证据

| 面 | 命令或工件 | 结果 |
| --- | --- | --- |
| 依赖图 | `pnpm install --frozen-lockfile` | 通过；lockfile 包含兼容的安全覆盖。 |
| 单元行为和 coverage | `release:check` 的 coverage gate 及其未 instrumented heavy-suite correctness lane | 配置选定的 source-plane coverage gate 通过：所有被 instrument 的文件均达到 100% statements、branches、functions 和 lines；被排除的 compiler/process suite 在独立 correctness lane 中通过。 |
| Coverage 排除项正确性 | release CI primary lane 中未 instrumented 的 compiler、subprocess 和 merge-heavy filter | 最终 CI primary 运行通过；该 lane 仍不计入 instrumented threshold 报告。 |
| 确定性 snapshot | `pnpm run test:snapshot` | 最终 replay 通过：13 个文件，126 个测试，2 个跳过。 |
| 不依赖 provider 的 E2E | `release:check` 的 e2e 步骤，该步骤设置 `DSH_E2E_MAX_WORKERS=1` | 最终无 key 运行通过：35 个文件，144 个测试；26 个文件和 61 个测试因平台或缺少 provider credential 而跳过。 |
| 静态和发布 gate | `release:check` CI primary 与 consumer lane，加上 `pnpm run typecheck`、`pnpm run lint` 和 `pnpm run hygiene` | CI primary 54/54 通过，consumer lane 11/11 通过；typecheck、lint、build、hygiene、publint、NodeNext、built invariant、built-bin smoke、browser consumer 和 packed consumer 均通过。 |
| 文档 | `pnpm run doc-sync` 和 translation pairing | 最终审计和 Agent Note 更新后通过：28/28 个 doc-sync gate。 |
| 安全 | `pnpm run security:check` | 5 个专项文件和 112 个测试通过；secret scan、configuration ownership、230 个 package invariant 以及生产依赖审计通过，未报告已知漏洞。 |
| 性能 | [`artifacts/engineering/performance/latest.json`](../../artifacts/engineering/performance/latest.json) | 已记录 Node 22.23.2/Linux x64 上 20,000 次确定性 microbench 工件；三个保守预算全部通过。 |
| Release 编排 | `pnpm run release:check` 使用串行 gate 和有界 coverage runner | 最终证据集覆盖 frozen install、两个 release family check、security、performance budget、CI primary（修复 pairing 后 54/54）、artifact/browser consumer（11/11）、npm pack、native Landlock rebuild 与 launcher test、native packed-install world-proof、packed-install smoke（241 个 tarball）以及串行 provider-independent E2E；不会请求 publish。 |

## 前后对比

本次工作前，持久化诊断 projection 没有共享 secret policy，带认证的 search 可以绕过通用 web egress controls，extension 和 skill metadata 没有提供 fail-closed admission facts，release validation 在 packed consumer 之前停止，launcher 只有 profile status 和 doctor。本次工作后，这些路径共享 redactor，authenticated search 使用 `webTransport`，bundle 和 skill 带有经过验证的 trust/integrity metadata，release validation 会消费 packed artifact，launcher 提供带稳定 JSON projection 的只读 agent/session/skill/plugin/workflow inventory。

| 维度 | 之前 | 之后 | 证据 |
| --- | --- | --- | --- |
| 架构 | 现有 plugin/capability seam 已较成熟，但 authenticated web egress 与 extension admission 是分开的关注点。 | 保留原有 seam；authenticated web call 使用 `webTransport`，extension/skill admission 使用明确的 security package。 | [architecture](../architecture.zh.md)、[security package](../../packages/util/extension-security/README.zh.md) |
| 安全 | 没有共享的诊断 redactor；authenticated search 可以绕过通用 egress validation；bundle trust facts 不完整。 | DNS-set 与 peer validation、redirect rejection、共享 projection/telemetry redaction、schema-1 admission metadata、integrity pin 和 dependency audit 均已覆盖。 | `security:check`、[threat model](../security/threat-model.zh.md) |
| 测试 | baseline 的 hygiene、unit、snapshot、e2e 和四分片 coverage 运行存在失败或 timeout。 | CI primary 54/54，通过 instrumented file 100% coverage，14,547 个测试通过；snapshot 13/13 个文件、consumer lane 11/11、无 key e2e 35/35 个文件。 | [`artifacts/engineering/baseline`](../../artifacts/engineering/baseline/)、本文证据表 |
| 性能 | Coverage 使用四个 partition 且在完成前失败；新 security path 没有 regression budget。 | 两个 coverage partition 完成；`perf:check` 的三个确定性 throughput floor 全部通过。 | [`latest.json`](../../artifacts/engineering/performance/latest.json) |
| 开发体验 | Launcher 只有 profile status 和 doctor 诊断。 | 只读 agent、session、skill、plugin、workflow inventory 支持稳定的 human 与 JSON 输出。 | [CLI inventory](../../apps/cli/src/inventory.ts) |
| 发布 | Release validation 不会把 DSH、vendored 和 native packed consumer artifact 一起消费。 | `release:check` 覆盖 frozen install、release-family check、browser/artifact consumer、npm pack、native world-proof、241-tarball packed install 和串行 e2e。 | [`release-check.ts`](../../scripts/release-check.ts) |

## 时间和资源证据

| 指标 | Baseline 工件 | 最终证据 | 限定 |
| --- | --- | --- | --- |
| 文档 gate | 6:02.92，通过 | 3:13.62，28/28 通过 | 同一主机和工具链；文档工作负载随文档集变化。 |
| Build | 1:33.84，通过 | CI primary 中的 build gate 32.47 秒，通过 | 最终值是 CI primary 内的 build 阶段。 |
| Coverage | 46:39.92，exit 1，四个 partition | merge coverage 19:52.79，加上 1:58.90 的 exempt correctness，通过 | 最终运行使用两个 partition 和有界 worker。 |
| 峰值内存 | Baseline 的 doc-sync 最高记录 2.42 GiB，coverage 最高 1.23 GiB | 最终证据运行未记录 | 不宣称改动后内存有所改善。 |
| Fast path 与 CLI startup | 未记录 | 未记录 | Startup 以及 session/loop/memory budget 仍是后续工作。 |

## 安全状态

网页抓取和带认证的搜索使用同一个 hardened transport。它限制 method 和 scheme，拒绝 URL 凭据和 redirect，解析全部 DNS 答案，拒绝 private、loopback、metadata、multicast、mapped 和 reserved 目的地，固定经过验证的 peer，应用 deadline 和 byte limit，并发送不含 request header 或 body 的脱敏决策 telemetry。

持久化工具参数、流式 tool-call fragment、assistant projection、telemetry 和 OpenTelemetry export 使用共享 redaction 工具。网页 display projection 也会序列化规范的安全参数对象，防止 duplicate-key 绕过。面向模型的外部内容带有明确的 untrusted-content marker 和 metadata，replay 会验证两者。

Bundle admission 要求 schema-1 安全 metadata、package-tree SHA-256 完整性、由 source 推导的 trust、明确的 capability 和 permission 集合以及 in-process isolation。User source 和 deny-by-default profile 需要外部 digest pin。Skill 仅保存 data，限制在声明的 capability 内，本地内容默认 untrusted 且只能由用户调用，并在加载 bundled directory 前重新验证 hash。

这些控制负责 extension 的分类和 admission，不会 sandbox 任意 in-process plugin JavaScript。规范的 model-visible session record 为 replay 保留原始 tool 和 result 内容，因此其中未标记的 secret 仍由部署和 provider 负责。威胁模型和 package contract 见 [docs/security/threat-model.md](../security/threat-model.zh.md)。

## 可靠性状态

Gate child 具有独立的 startup、execution 和 teardown budget，并执行受控的 process-tree cleanup 和诊断。Coverage partition 会等待所有 child 后再 merge，并且只删除自己拥有的 report path。Subprocess provider 为 live runtime 使用一个 process-level exit listener，ACP stdio adapter 在 reload 时复用，避免 listener 累积。

Release e2e 步骤固定使用一个 worker，因为完整 PTY 关闭回归会与其他真实进程 fixture 争用宿主机资源；直接运行 `test:e2e` 仍可通过 `DSH_E2E_MAX_WORKERS` 配置。

Snapshot harness waiter 保留最后一个 domain failure，不会用 polling library timeout 替换它。Source 和 built-library fixture 使用确定性 normalization；预期的 stderr case 仍然可见，不会被全局抑制。Warning 分类明确：FIXED 覆盖 baseline 中已在实现和 fixture 内处理的 listener-count 与 duplicate-key 原因；UPSTREAM 覆盖 SQLite experimental warning 和 Vite 的 tsconfig-paths 建议；NON-ACTIONABLE 覆盖 Vitest DateTimeFormat mock、LaTeX strict-mode fixture message 以及 Codex test-harness PATH/approval diagnostic；JUSTIFIED 覆盖可选架构 package 以及现有较大的 `vendor` 和 `cpp` chunk。最终运行没有保留专门的 warning-only transcript。

## 性能状态

最新确定性工件记录了 20,000 次 Linux x64 测量：redaction JSON-object text 为 110.44 ms / 181,097 ops/s；public URL egress validation 为 28.97 ms / 690,367 ops/s；extension security manifest parsing 为 19.57 ms / 1,021,980 ops/s。每项都通过保守的 regression floor；这些不是远程 provider 的 latency 声明。

Production client build 仍报告约 744.87 KB 的 `vendor` 和 637.59 KB 的 `cpp`，超过现有 warning threshold。Split 和 lazy-load 仍是后续优化工作。

## CLI 和开发体验

没有 profile 时 source launcher 会打印 help；CLI 现在提供 `plugin`、只读的 `status`、`doctor` 和 inventory，支持 human 与 JSON 输出。Inventory 覆盖 durable agent/session record、本地和 shipped skill、static plugin row 以及 workflow capability row；session export/replay 仍是只读 projection。`test:affected`、`lint:affected`、`typecheck:affected`、`security:check`、`perf:check` 和 `release:check` 都是一级 command。Affected selector 会把 dirty root、lockfile、vendor、native 和 configuration 变更升级为完整验证。

CLI status 和 doctor 报告经过验证的 profile composition。Live Fiber state、process control、workflow execution、plugin installation/removal 和 provider-specific management 仍由 application-specific command plugin 拥有，bootstrap CLI 不重复实现。

## 架构与迁移

这些改动保留 Service Definition / Service Provider / Consumer capability seam，并将 `webTransport` 添加为 authenticated egress seam。Source-plane test 继续把 workspace import 解析到 `src`；artifact-plane check 通过明确的 smoke path 使用构建后的 `lib`。Model-visible value 仍与 durable session event 绑定。

每个 installable bundle 都必须在 `package.json` 声明 schema-1 security envelope。Profile-local 或 deny-by-default bundle 需要匹配的 `sha256:` pin；在真正的 process provider 存在前，请求 process isolation 会 fail closed。现有 session format version 保持 0；这些改动不需要 session-log migration。只要依赖图仍需要 lockfile security override，就必须保留它们。

## 已知限制

本次无 key 运行没有 real provider call，因为没有提供 `DEEPSEEK_API_KEY`。本 Linux 主机未运行 Windows 和 Wine gate。Extension policy 是 admission 和 integrity metadata，不是 JavaScript sandbox。规范的 model-visible log 有意不由 redactor 重写。Live 和 mutating operational control 仍属于 application plugin。启动、session、loop 和 memory benchmark 尚未设置预算。客户端 chunk warning 仍待优化。

完整 release sequence 是 `pnpm run release:check`；它验证 frozen dependency、两个 release family、security、performance budget、CI primary 与 browser consumer gate、npm 和 native packed artifact、通过已安装 launcher 的 native confinement、packed consumer installation 以及不依赖 provider 的 E2E，且不会 publish。最终证据使用 `DSH_GATE_CONCURRENCY=1`、两个 coverage partition、有界 coverage timeout 和串行 e2e worker pool。
