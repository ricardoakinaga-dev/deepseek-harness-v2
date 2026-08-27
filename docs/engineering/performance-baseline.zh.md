# 性能基线

[English](performance-baseline.md) | 中文

新鲜静态基线运行于 4 个 CPU 和约 15 GiB 内存。`doc-sync` 用时 6:02.92，峰值 RSS 2.4 GiB；typecheck 用时 0:57.69、峰值 RSS 1.4 GiB；lint 用时 2:56.79、峰值 RSS 2.9 GiB；build 用时 1:33.84、峰值 RSS 1.5 GiB。完整 unit suite 用时 15:28.57，在一个测试失败前峰值 RSS 为 1.1 GiB。E2E 用时 2:20.73，snapshot 用时 7:11.88。

生产构建报告了两个超过 500 KB 警告阈值的 chunk：约 744.87 KB 的 `vendor` 和 637.59 KB 的 `cpp`。这是发布优化工作项，不是修改警告阈值的理由。后续测量必须记录命令、工具链、用时、峰值 RSS，以及运行属于 source plane 还是 artifact plane。

测试和 gate 协调器当前会并发运行多个昂贵子进程。可靠性工作先增加显式预算和清理，再优化并行度，因为留下 worker 或 coverage 数据的更快运行不是可信的测量。
