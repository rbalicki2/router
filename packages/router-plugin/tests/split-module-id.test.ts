import { describe, expect, it } from 'vitest'
import {
  createSplitModuleId,
  parseSplitModuleId,
} from '../src/core/split-module-id'
import { createCodeSplitterTransforms, routeFile } from './regression-helpers'

function dynamicImportSources(code: string) {
  return [...code.matchAll(/import\(\s*(["'])(.+?)\1\s*\)/g)]
    .map((match) => match[2]!)
    .sort()
}

describe('split module ids', () => {
  it('parses the id of every split module the reference route imports', async () => {
    const file = routeFile('{-$locale}/(marketing)/about')
    const splitter = await createCodeSplitterTransforms(
      {
        codeSplittingOptions: {
          defaultBehavior: [
            ['loader'],
            ['pendingComponent', 'component'],
            ['errorComponent'],
          ],
        },
      },
      { [file]: '/{-$locale}/about' },
    )
    const reference = splitter.reference(
      `
import { createFileRoute } from '@tanstack/react-router'
export const Route = createFileRoute('/{-$locale}/about')({
  loader: () => ({ title: 'About' }),
  component: () => <p>about</p>,
  errorComponent: () => <p>error</p>,
})
`,
      file,
    )!
    const ids = dynamicImportSources(reference)

    expect(ids.map((id) => parseSplitModuleId(id))).toEqual([
      { routeFile: file, grouping: ['component', 'pendingComponent'] },
      { routeFile: file, grouping: ['errorComponent'] },
      { routeFile: file, grouping: ['loader'] },
    ])
    expect(
      ids.map((id) => {
        const { routeFile: splitRouteFile, grouping } = parseSplitModuleId(id)!
        return createSplitModuleId(splitRouteFile, grouping)
      }),
    ).toEqual(ids)
  })

  it('creates the same id for any order of the grouping', () => {
    const file = routeFile('posts')
    expect(createSplitModuleId(file, ['pendingComponent', 'component'])).toBe(
      createSplitModuleId(file, ['component', 'pendingComponent']),
    )
  })

  it('ignores other query parameters', () => {
    const file = routeFile('posts')
    const id = createSplitModuleId(file, ['component'])
    const expected = { routeFile: file, grouping: ['component'] }
    expect(parseSplitModuleId(`${id}&t=123`)).toEqual(expected)
    expect(
      parseSplitModuleId(`${file}?v=abc&${id.slice(id.indexOf('?') + 1)}`),
    ).toEqual(expected)
  })

  it('returns null for ids the code splitter did not create', () => {
    const file = routeFile('posts')
    expect(parseSplitModuleId(file)).toBeNull()
    expect(parseSplitModuleId(`${file}?tsr-shared=1`)).toBeNull()
    expect(parseSplitModuleId(`${file}?tsr-split=`)).toBeNull()
    expect(parseSplitModuleId(`${file}?tsr-split=head`)).toBeNull()
  })
})
