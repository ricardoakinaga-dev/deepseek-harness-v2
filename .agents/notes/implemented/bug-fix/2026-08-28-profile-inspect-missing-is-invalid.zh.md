# Agent Note：缺失 profile 的检查必须无效

Status: implemented

[English](2026-08-28-profile-inspect-missing-is-invalid.md) | 中文

## 问题

无启动的 `dsh profile inspect` 命令复用了 doctor 检查，却只统计 severity 为 `error` 的检查。因此不存在的 profile 仍会返回成功的 inspection，即使命令没有任何选中的 profile 可以检查。

## 决定

当 `report.profile.exists === false` 时，profile inspection 对 `inspect` 和 `validate` 都返回无效结果。JSON 输出保留 profile descriptor 与检查列表，设置 `valid: false`，并使用稳定的 validation exit code。已有的 malformed metadata 诊断和人类可读输出保持不变。

## 验证

CLI operational suite 覆盖缺失的 `web` profile，并断言 validation exit code 与 `valid: false` JSON 结果。已有的有效 profile 和 malformed profile 用例仍然覆盖。

## 考虑过的替代方案

**把 inspection 视为只负责 discovery。** 否决：选中的 profile 名称是命令输入；在 referent 不存在时返回成功会让自动化报告一个从未检查过的状态。

**向 doctor 列表添加 synthetic error check。** 否决：profile existence 已在 profile descriptor 中表达，inspection 结果可以直接使用这一事实，无需复制诊断。

## 后果

自动化可以使用现有的 `valid` 字段和 exit code 区分已检查的 profile 与缺失的 profile。profile list 仍是 discovery 操作，空目录仍可成功报告。
