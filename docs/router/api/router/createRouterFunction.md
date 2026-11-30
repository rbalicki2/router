---
id: createRouterFunction
title: createRouter function
---

The `createRouter` function accepts a [`RouterOptions`](./RouterOptionsType.md) object and creates a new [`Router`](./RouterClass.md) instance.

## createRouter options

- Type: [`RouterOptions`](./RouterOptionsType.md)
- Required
- The options that will be used to configure the router instance.

## createRouter returns

- An instance of the [`Router`](./RouterType.md).

## Examples

```tsx
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'

const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
})

export default function App() {
  return <RouterProvider router={router} />
}
```

## Using Pico in this fork

`createPicoRouter` accepts the same options as `createRouter`. On the client, `RouterProvider` and hooks such as `useRouterState` subscribe to Pico stores. Server rendering uses the same nonreactive stores as `createRouter`.

```tsx
import { createPicoRouter } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'

const router = createPicoRouter({ routeTree })
```

Outside React, call a Pico store's `subscribe` method to receive updates. Keep using `createRouter` if a TanStack Store computation needs to track reads of `router.state` or `router.stores` automatically.

For an `instanceof` check that works with either factory, use `RouterCore` from `@tanstack/router-core`. `createPicoRouter` constructs a `RouterCore` directly.
