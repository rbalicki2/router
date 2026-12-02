# React Router navigation in Chrome

Six additional workloads drive TanStack’s production React client-navigation fixture. A sample measures the time from calling `router.navigate` until the router reaches the expected location and React commits the expected link destination to the DOM. The harness uses a mutation observer if the DOM still needs to catch up. Search cases also verify the loader checksum. These times end at DOM commit, before browser paint.

| Workload | What changes |
| --- | --- |
| Same-route parameter | Alternate item IDs while keeping the item route mounted. |
| Nested detail toggle | Enter and leave the details route for the same item. |
| Search cache hit | Alternate two previously visited search pages within the fixture's 60-second stale time. |
| Search new page | Navigate to a previously unseen page on every iteration, triggering the fixture's loader. |
| Search filter change | Keep the page fixed and switch between two filters observed by mounted subscribers. |
| Superseded navigation | Start a context navigation and immediately issue an item navigation. Wait for both promises and verify the final item. |

Build the stock and Pico versions in separate checkouts. In each checkout install the locked workspace dependencies and run the production build.

```sh
CI=1 NX_DAEMON=false pnpm nx run-many -p @benchmarks/client-nav -t build:react --skipRemoteCache
```

From the fork, pass the checkout containing the built fixture, an output filename, the zero-based block number and the number of measured operations per workload.

```sh
node benchmarks/pico-react-router/browser/run.mjs /path/to/stock stock-0.json 0 240
node benchmarks/pico-react-router/browser/run.mjs /path/to/pico pico-0.json 0 240
```

Set `CHROME_PATH` to use a local Chrome executable. Each invocation starts a fresh browser; each workload gets a fresh page and 40 warmup navigations. The block number rotates workload order. Alternate engine order across matched blocks. Raw timings are milliseconds per navigation.
