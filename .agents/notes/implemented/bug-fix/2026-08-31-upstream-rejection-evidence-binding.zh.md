# Agent Note: 保持 rejected upstream evidence 可定位

Status: implemented

[English](2026-08-31-upstream-rejection-evidence-binding.md) | 中文

## Problem

Risk 或 merge driver rejection 会写入 immutable analysis artifacts，但 durable rejected state 没有保存其目录。因此后续 report operation 无法加载导致 rejection 的 analysis。Conflict bundle 也遗漏了只在 merge-driver diagnostics 中命名的 paths。

## Decision

Rejected state 与 analyzed state 一样绑定到 integration evidence directory。Merge simulation 解析 Git conflict lines 以及配置的 translation-pairing driver 发出的 content 和 structural diagnostics，conflict evidence 同时保存解析出的 paths 和 simulation output。

## Alternatives considered

**只通过扫描目录来查找 rejected evidence。** 不予采用：state record 是 operation 的权威查找依据，必须标识确切 evidence。

**只保存 Git 的 index-conflict paths。** 不予采用：merge driver 可能在 Git 创建 index conflict 之前拒绝输入，因此其 diagnostics 也是 merge result 的一部分。

## Consequences

`report` 可以在不猜测目录的情况下检查 rejected integration，operator 也能获得手工 reconciliation 所需的 merge-driver diagnostics。当 risk 或 simulated merge 违反 policy 时，candidate creation 仍然保持 blocked。
