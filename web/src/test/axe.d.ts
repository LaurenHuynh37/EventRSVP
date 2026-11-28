// vitest-axe's own typings extend an old global namespace; this teaches
// current vitest about expect(await axe(...)).toHaveNoViolations().
import type { AxeMatchers } from 'vitest-axe/matchers'

declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  interface Assertion<T = any> extends AxeMatchers {}
  interface AsymmetricMatchersContaining extends AxeMatchers {}
}
