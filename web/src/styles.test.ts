import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createApiClient } from './api/client'
import { fakeApi } from './test/fakes'

// Read from disk: the test config turns CSS off, which would make a ?raw import come back empty.
// (Tests run from the web/ folder.)
const css = readFileSync('src/styles.css', 'utf8')
const indexHtml = readFileSync('index.html', 'utf8')

describe('the files were actually read', () => {
  it('are not empty', () => {
    expect(css.length).toBeGreaterThan(1000)
    expect(indexHtml.length).toBeGreaterThan(100)
  })
})

// ---- read the colour tokens straight out of the stylesheet ----

function tokens(block: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const [, name, value] of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) found[name] = value
  return found
}

const lightBlock = css.slice(css.indexOf(':root {'), css.indexOf('@media (prefers-color-scheme: dark)'))
const darkStart = css.indexOf('@media (prefers-color-scheme: dark)')
const darkBlock = css.slice(darkStart, css.indexOf('/* ---------- base', darkStart))

const THEMES = { light: tokens(lightBlock), dark: { ...tokens(lightBlock), ...tokens(darkBlock) } }

// WCAG 2 contrast ratio between two #rrggbb colours.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// [foreground, background] pairs where the foreground is TEXT (needs 4.5:1).
const TEXT_PAIRS = [
  ['ink', 'paper'], ['ink', 'surface'], ['ink', 'liner'],
  ['ink-soft', 'paper'], ['ink-soft', 'surface'],
  ['blue', 'paper'], ['blue', 'surface'],
  ['on-blue', 'blue'], ['on-red', 'red'],
  ['red', 'paper'], ['red', 'surface'],
  ['going', 'going-bg'], ['waitlisted', 'waitlisted-bg'], ['maybe', 'maybe-bg'],
  ['declined', 'declined-bg'], ['pending', 'pending-bg'],
  ['waitlisted', 'paper'], // the waitlist chips sit on the page
] as const

// Pairs that are shapes or borders a person must still see (need 3:1).
const SHAPE_PAIRS = [['edge', 'surface'], ['edge', 'paper'], ['blue', 'paper'], ['ink', 'surface'], ['red', 'surface']] as const

describe.each(Object.entries(THEMES))('colour contrast, %s mode', (_name, theme) => {
  it('defines every token the pairs use', () => {
    for (const token of new Set([...TEXT_PAIRS, ...SHAPE_PAIRS].flat())) expect(theme[token], token).toBeTruthy()
  })

  it.each(TEXT_PAIRS)('text %s on %s is at least 4.5:1', (fg, bg) => {
    expect(contrast(theme[fg], theme[bg])).toBeGreaterThanOrEqual(4.5)
  })

  it.each(SHAPE_PAIRS)('%s against %s is at least 3:1', (fg, bg) => {
    expect(contrast(theme[fg], theme[bg])).toBeGreaterThanOrEqual(3)
  })
})

describe('colour is not scattered through the stylesheet', () => {
  it('uses hex colours only inside the two token blocks', () => {
    const outside = css.replace(lightBlock, '').replace(darkBlock, '')
    expect(outside.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([])
  })
})

describe('motion', () => {
  it('turns every animation and transition off for people who ask for reduced motion', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation:\s*none !important/)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*transition:\s*none !important/)
  })
})

describe('privacy and basics', () => {
  it('tells browsers not to send the page address (which holds an invite token) to other sites', () => {
    expect(indexHtml).toContain('<meta name="referrer" content="no-referrer"')
  })

  it('works on a phone: sets a viewport', () => {
    expect(indexHtml).toContain('name="viewport"')
  })

  it('sets the page language', () => {
    expect(indexHtml).toContain('<html lang="en">')
  })
})

describe('the test fake and the real client', () => {
  // If a screen starts calling an Api method that only one of them has, tests
  // would pass against the fake and crash against the real thing.
  it('offer exactly the same methods', () => {
    const real = Object.keys(createApiClient({ getToken: () => null })).sort()
    const fake = Object.keys(fakeApi()).sort()
    expect(fake).toEqual(real)
  })
})
