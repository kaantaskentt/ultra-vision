// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const home = 'https://ultra-vision.vercel.app/'
const read = (path: string) => readFileSync(path, 'utf8')

it('shares a single public address and cover across search and social previews', () => {
  const html = new DOMParser().parseFromString(read('index.html'), 'text/html')
  expect(html.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(home)
  expect(html.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(home)
  for (const selector of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) {
    expect(html.querySelector(selector)?.getAttribute('content')).toBe(home + 'casa/cover.png')
  }
  expect(read('public/robots.txt')).toContain('Sitemap: ' + home + 'sitemap.xml')
  expect(read('public/sitemap.xml')).toContain('<loc>' + home + '</loc>')
})

it('keeps the package homepage and README links on the production host', () => {
  expect(JSON.parse(read('package.json')).homepage).toBe(home)
  const links = read('README.md').replaceAll('&amp;', '&').match(/https:\/\/[\w.-]+\.vercel\.app[^\s")]*/g) ?? []
  expect(links).toEqual(expect.arrayContaining([home, home + 'studio?layout=duo&enter=1', home + 'studio?lab=1']))
  for (const link of links) expect(link.startsWith(home)).toBe(true)
})
