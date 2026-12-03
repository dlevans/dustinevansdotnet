import { useEffect, useRef, useSyncExternalStore } from 'react'

const CLIENT = 'ca-pub-1147838882537189'

// Ad units from the AdSense dashboard (Ads → By ad unit).
const SLOTS = {
  vertical: '8087986262', // DisplayAd01V
  horizontal: '8534920854', // AdUnitH01
}

/** `fixed` units take their size from CSS, so they carry no data-ad-format. */
function AdUnit({ format, fixed }) {
  const ref = useRef(null)

  useEffect(() => {
    // Each <ins> may only be requested once (StrictMode runs effects twice).
    if (ref.current.dataset.requested) return
    ref.current.dataset.requested = 'true'
    try {
      ;(window.adsbygoogle = window.adsbygoogle || []).push({})
    } catch (e) {
      console.warn('AdSense failed', e)
    }
  }, [])

  return (
    <ins
      ref={ref}
      className="adsbygoogle"
      style={{ display: 'block' }}
      data-ad-client={CLIENT}
      data-ad-slot={SLOTS[format]}
      data-ad-format={fixed ? undefined : format}
      data-full-width-responsive={fixed ? undefined : 'false'}
      data-adtest={import.meta.env.DEV ? 'on' : undefined}
    />
  )
}

/** Banner below the nav. Pass a `key` per page so each page gets a fresh ad. */
export function TopAd() {
  return (
    <aside className="top-ad" aria-label="Advertisement">
      <div className="container top-ad__slot">
        <AdUnit format="horizontal" fixed />
      </div>
    </aside>
  )
}

/** Banner between sections, or above the footer. Same `key` advice as TopAd. */
export function BannerAd() {
  return (
    <aside className="banner-ad container" aria-label="Advertisement">
      <AdUnit format="horizontal" fixed />
    </aside>
  )
}

// Keep in sync with .with-ad in index.css.
// Read lazily: the build also renders these pages in Node, where there's no matchMedia.
const wideQuery = () => window.matchMedia('(min-width: 1100px)')
const subscribe = (cb) => {
  const wide = wideQuery()
  wide.addEventListener('change', cb)
  return () => wide.removeEventListener('change', cb)
}

/**
 * Page content with a vertical ad beside it. On screens too narrow for a
 * sidebar the ad isn't rendered at all (AdSense errors on hidden units).
 * Pass a `key` per page so each page gets a fresh ad.
 */
export default function WithSideAd({ children }) {
  const showAd = useSyncExternalStore(subscribe, () => wideQuery().matches, () => false)
  return (
    <div className="with-ad">
      <div className="with-ad__main">{children}</div>
      {showAd && (
        <aside className="with-ad__side" aria-label="Advertisement">
          <AdUnit format="vertical" />
        </aside>
      )}
    </div>
  )
}
