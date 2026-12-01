# TanStack Router React client navigation

TanStack Router supplies all 17 benchmark programs. The upstream build uses TanStack Store 0.11.2. The fork uses Pico for the same 16 production React apps. Each row compares ten pairs of fresh Vitest processes on one Apple M5 Pro, with five pairs in each order. The harness runs in jsdom. The separate Chrome check covered the mixed and 200-link apps.

The upstream source is TanStack/router `7d3d3cac8`. The measured fork source matches `1bb72b987` byte for byte. The production Pico route uses the engine from Isograph `26644a430`. Eight pairs that failed the host audit were discarded and repeated. All 170 accepted pairs passed the sleep and external CPU checks.

Times are median process means in milliseconds per upstream iteration. The percentage is the median within-pair change in elapsed time with Pico. A negative value means Pico completed the iteration faster. Intervals are pointwise 95% paired bootstrap intervals across processes. The raw CSV contains the per-process means, p99s and sample counts.

| Upstream workload | Stock (ms) | Pico (ms) | Paired change | 95% interval |
| --- | ---: | ---: | ---: | --- |
| mixed | 1.068 | 1.030 | -3.3% | [-4.6%, -2.2%] |
| async-pipeline | 1.193 | 1.189 | -0.4% | [-1.3%, +0.6%] |
| control-flow | 1.814 | 1.850 | +2.2% | [+1.9%, +3.0%] |
| head | 1.749 | 1.757 | 0.0% | [-0.9%, +0.8%] |
| history | 1.099 | 1.106 | +0.7% | [+0.2%, +1.3%] |
| hydration | 5.361 | 5.552 | +1.6% | [-9.8%, +7.7%] |
| link-churn | 2.505 | 2.489 | -1.0% | [-4.1%, +0.5%] |
| link-mount | 1.515 | 1.594 | +4.0% | [+3.2%, +6.1%] |
| link-mount-intent | 1.533 | 1.607 | +4.7% | [+2.7%, +5.9%] |
| links | 1.033 | 1.039 | +0.7% | [-0.8%, +0.9%] |
| loaders | 1.168 | 1.154 | -1.0% | [-1.5%, +0.1%] |
| mount | 0.791 | 0.805 | +2.0% | [+1.1%, +2.6%] |
| nested-params | 2.819 | 2.811 | +0.4% | [-1.2%, +0.8%] |
| preload | 1.727 | 1.736 | +0.2% | [-1.0%, +1.2%] |
| rewrites | 0.980 | 0.987 | +0.2% | [-0.5%, +1.3%] |
| route-tree-scale | 1.377 | 1.362 | -1.2% | [-1.7%, -0.1%] |
| search-params | 1.606 | 1.585 | -1.1% | [-1.7%, -0.5%] |

Three slowdowns retain a two-sided p-value below 0.05 after adjustment for the 17 comparisons: control flow (+2.2%), mounting (+2.0%), and link mounting with intent preloading (+4.7%). Mixed navigation was 3.3% faster in the prespecified comparison. Its adjusted p-value across the full suite is 0.055.

The JSON also includes p99 intervals, the effect in each engine order, and two-sided exact signed-rank p-values adjusted across the 17 mean-latency comparisons using Holm’s method.
