import { createIdentifier, decodeIdentifier } from '@tanstack/router-utils'
import { splitRouteIdentNodes, tsrSplit } from './constants'
import type { SplitRouteIdentNodes } from './constants'

// Describes a module the code splitter creates from part of a route file.
export type SplitModuleIdInfo = {
  // The route file the module is split from, as it appears in the id.
  routeFile: string
  // The route properties the module is created for: one grouping of
  // `codeSplittingOptions`, sorted. A route that does not define every
  // property of the grouping has no export for the missing ones.
  grouping: Array<SplitRouteIdentNodes>
}

// Returns the id the code splitter gives the module that holds `grouping`
// of `routeFile`. Bundlers report this id as the module's id and as the
// facade module id of the chunk the module starts.
export function createSplitModuleId(
  routeFile: string,
  grouping: Array<SplitRouteIdentNodes>,
): string {
  const params = new URLSearchParams()
  params.append(tsrSplit, createIdentifier(grouping))
  return `${routeFile}?${params.toString()}`
}

// Returns the route file and grouping of a module id the code splitter
// created, or `null` for any other id. Other query parameters a bundler adds
// to the id (`?v=`, `?t=`) are ignored.
export function parseSplitModuleId(id: string): SplitModuleIdInfo | null {
  const queryIndex = id.indexOf('?')
  if (queryIndex < 0) {
    return null
  }
  const splitValue = new URLSearchParams(id.slice(queryIndex + 1)).get(tsrSplit)
  if (!splitValue) {
    return null
  }
  const grouping = [...new Set(decodeIdentifier(splitValue))].filter(
    (node): node is SplitRouteIdentNodes =>
      splitRouteIdentNodes.includes(node as SplitRouteIdentNodes),
  )
  if (grouping.length === 0) {
    return null
  }
  return { routeFile: id.slice(0, queryIndex), grouping }
}
