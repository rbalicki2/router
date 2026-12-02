import { mountTestApp } from './app.js'

function committed(test) {
  if (test()) {
    return
  }
  return new Promise((resolve, reject) => {
    const observer = new MutationObserver(() => {
      if (test()) {
        observer.disconnect()
        clearTimeout(deadline)
        resolve()
      }
    })
    const deadline = setTimeout(() => {
      observer.disconnect()
      reject(
        Error(
          'Router state and rendered link did not reach the expected destination',
        ),
      )
    }, 3000)
    observer.observe(document.querySelector('main'), {
      childList: true,
      subtree: true,
      attributes: true,
    })
  })
}

function destination(name, index) {
  if (name.startsWith('search-')) {
    const page =
      name === 'search-new-page'
        ? index + 1
        : name === 'search-cache-hit'
          ? 1 + (index % 2)
          : 1
    const filter = name === 'search-filter-change' && index % 2 ? 'open' : 'all'
    return { path: '/search', page, filter, link: 'search-next-page' }
  }
  const id = name === 'nested-detail-toggle' ? 1 : 1 + (index % 2)
  const details = name === 'nested-detail-toggle' && index % 2
  return {
    path: '/items/' + id + (details ? '/details' : ''),
    id,
    details,
    link: details ? 'items-parent' : 'items-details',
  }
}

export async function measure(name, samples) {
  const { router, unmount } = mountTestApp(document.querySelector('main'))
  try {
    await router.load()
    await committed(() =>
      document.querySelector('[data-testid="items-details"]'),
    )
    const durations = []
    for (let index = 0; index < 40 + samples; index++) {
      const target = destination(name, index)
      const args = target.page
        ? {
            to: '/search',
            search: { page: target.page, filter: target.filter },
            replace: true,
          }
        : {
            to: target.details ? '/items/$id/details' : '/items/$id',
            params: { id: target.id },
            replace: true,
          }
      const selector = '[data-testid="' + target.link + '"]'
      const visible = () => {
        if (router.state.location.pathname !== target.path) {
          return false
        }
        const link = document.querySelector(selector)
        if (!link) {
          return false
        }
        const href = new URL(link.href)
        if (!target.page) {
          return (
            href.pathname ===
            (target.details ? '/items/' + target.id : target.path + '/details')
          )
        }
        return (
          Number(href.searchParams.get('page')) === target.page + 1 &&
          href.searchParams.get('filter') === target.filter
        )
      }
      const start = performance.now()
      if (name === 'superseded-navigation') {
        await Promise.all([
          router.navigate({
            to: '/ctx/$id',
            params: { id: index + 1 },
            replace: true,
          }),
          router.navigate(args),
        ])
      } else {
        await router.navigate(args)
      }
      await committed(visible)
      const elapsed = performance.now() - start
      if (target.page) {
        const match = router.state.matches.at(-1)
        if (
          match.loaderData?.checksum !==
          target.page * 17 + target.filter.length
        ) {
          throw Error('Incorrect search loader data')
        }
      }
      if (index >= 40) {
        durations.push(elapsed)
      }
    }
    return durations
  } finally {
    unmount()
  }
}
