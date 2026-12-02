import { createServer } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'

const [checkout, output, blockArg = '0', samplesArg = '200'] =
  process.argv.slice(2)
const root = resolve(checkout)
const { chromium } = createRequire(join(root, 'package.json'))(
  '@playwright/test',
)
const bundle = await readFile(
  join(root, 'benchmarks/client-nav/react/dist/app.js'),
)
const driver = await readFile(new URL('./workloads.mjs', import.meta.url))
const server = createServer((req, res) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
  if (req.url === '/app.js' || req.url === '/workloads.mjs') {
    res.setHeader('Content-Type', 'text/javascript')
    res.end(req.url === '/app.js' ? bundle : driver)
  } else {
    res.setHeader('Content-Type', 'text/html')
    res.end('<!DOCTYPE html><html><body><main></main></body></html>')
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  )
  const names = [
    'same-route-param',
    'nested-detail-toggle',
    'search-cache-hit',
    'search-new-page',
    'search-filter-change',
    'superseded-navigation',
  ]
  const block = Number(blockArg)
  const times = {}
  const order = names
    .slice(block % names.length)
    .concat(names.slice(0, block % names.length))
  for (const name of order) {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(String(error)))
    await page.goto('http://127.0.0.1:' + server.address().port)
    times[name] = await page.evaluate(
      async ({ name, samples }) => {
        const { measure } = await import('/workloads.mjs')
        return measure(name, samples)
      },
      { name, samples: Number(samplesArg) },
    )
    if (errors.length) {
      throw Error(errors.join('\n'))
    }
    await page.close()
  }
  await writeFile(
    output,
    JSON.stringify({ browser: browser.version(), block, times }) + '\n',
  )
} finally {
  await browser?.close()
  server.close()
}
