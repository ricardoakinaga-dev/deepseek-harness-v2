# Performance baseline

English | [中文](performance-baseline.zh.md)

The fresh static baseline ran on 4 CPUs and approximately 15 GiB RAM. `doc-sync` took 6:02.92 and reached 2.4 GiB RSS; typecheck took 0:57.69 and 1.4 GiB RSS; lint took 2:56.79 and 2.9 GiB RSS; build took 1:33.84 and 1.5 GiB RSS. The full unit suite took 15:28.57 and reached 1.1 GiB RSS before failing one test. E2E took 2:20.73 and snapshot took 7:11.88.

The production build reports two chunks over the 500 KB warning threshold: approximately 744.87 KB for `vendor` and 637.59 KB for `cpp`. These are release optimization work items, not a reason to alter the warning threshold. Future measurements must record the command, toolchain, elapsed time, peak RSS, and whether the run was source-plane or artifact-plane.

Test and gate coordinators currently run several expensive children concurrently. The reliability work adds explicit budgets and cleanup before optimizing parallelism, because an apparently faster run that leaves workers or coverage data behind is not a trustworthy measurement.
