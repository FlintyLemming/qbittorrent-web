import { ErrorBoundary, lazy, Suspense, type JSX } from 'solid-js'
import { t } from '~/i18n'
import { Button } from '~/ui/Button'
import { Spinner } from '~/ui/Feedback'

function hintFor(err: unknown): string {
  console.error(err)
  return t('app.page_failed_hint')
}

/** Wraps a lazy-loaded page with a delayed spinner and a reload error card. */
export function lazyPage<P extends object>(
  load: () => Promise<{ default: (p: P) => JSX.Element }>,
  reload: () => void = () => location.reload(),
): (p: P) => JSX.Element {
  const Page = lazy(load)
  return function LazyRoute(props: P) {
    return (
      <ErrorBoundary
        fallback={(err) => (
          <div class="fp-center tr-lazy-card" role="alert">
            <div class="tr-lazy-title">{t('app.page_failed')}</div>
            <div class="tr-lazy-hint">{hintFor(err)}</div>
            <Button variant="primary" onClick={() => reload()}>
              {t('app.reload')}
            </Button>
          </div>
        )}
      >
        <Suspense
          fallback={
            <div class="fp-center">
              <Spinner />
            </div>
          }
        >
          <Page {...props} />
        </Suspense>
      </ErrorBoundary>
    )
  }
}
