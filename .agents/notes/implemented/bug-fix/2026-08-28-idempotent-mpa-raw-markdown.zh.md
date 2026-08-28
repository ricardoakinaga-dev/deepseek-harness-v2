# Agent Note：让 MPA raw-Markdown 输出具备幂等性

Status: implemented

[English](2026-08-28-idempotent-mpa-raw-markdown.md) | 中文

## 问题

VitePress MPA 会在同一进程中多次调用网站构建 hook。第一次调用会生成 raw-Markdown twin，因此第二次调用把这些由 projector 拥有的文件当成无关构建输出，并在文档构建完成前失败。

## 决策

按输出根目录在经过验证的 disposable manifest 中记录 `emitRawMarkdownPages` 写入的确切路径及 SHA-256 与 byte count identity，并在同一进程中使用内存缓存。后续调用只能替换内容与 identity 一致的路径；修改过或没有标记的文件仍然会触发冲突检查并失败。当前 manifest 移除的 route 只有在原有 bytes 仍与记录一致时才会删除，manifest 自身通过 temporary file、fsync 和 rename 替换。

## 验证

projector 测试会针对同一输出目录调用两次 raw-Markdown emission，检查 content-bound manifest，拒绝修改过的 owned file 与只有路径的 legacy manifest，删除未修改的 withdrawn route，并拒绝删除已修改的 stale file。`RepositoryCleaner` 会删除生成的网站 cache 与 MPA 输出，且其测试覆盖这两条路径。在该清理后的输出目录上，MPA documentation build 通过并生成 ownership manifest。

## 考虑过的替代方案

- **每次 emission 前删除所有预期的 raw-Markdown 路径**：否决，因为 public 文件或其他构建生产者生成的文件可能共享该路径，必须继续受到保护。
- **对所有 Markdown 输出禁用冲突检查**：否决，因为该检查可以防止 projector 静默覆盖 VitePress 或 public asset。
- **只记录路径**：否决，因为后续构建生产者可能修改已经归属的路径，而 projector 没有证据判断替换或 stale deletion 是否安全。

## 后果

重复的 MPA build hook 可以刷新 projector 自己拥有的 twin，同时继续保护其他生产者拥有的文件。只有经过验证的 projector manifest 标记了确切路径且 bytes 未改变时，过期输出才可被替换或删除；没有标记、legacy 或被外部修改的输出会 fail closed，构建前需要运行 `pnpm run clean`。repository cleaner 现在将生成的网站 cache 与 `.dist` 目录作为明确的 disposable output 管理。manifest 写入在文件替换步骤具备 crash-consistent 语义，但不提供跨进程 build lock，也不为违反 rename/fsync 语义的 host filesystem 声明 durability。
