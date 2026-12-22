import type { NextJob } from '../domain/types'
import { shortAddress } from './address'

/**
 * Links that open the native iPhone apps (universal links; fall back to the web if the app is missing).
 * With a point they drive to it; an address typed by hand is searched by its text.
 */
export function directionLinks(p: NextJob): { name: 'Apple Maps' | 'Google Maps' | 'Waze'; href: string }[] {
  const point = p.lat !== undefined && p.lon !== undefined ? `${p.lat},${p.lon}` : undefined
  const text = encodeURIComponent(shortAddress(p.label))
  return [
    { name: 'Apple Maps', href: `https://maps.apple.com/?daddr=${point ?? text}&q=${text}&dirflg=d` },
    { name: 'Google Maps', href: `https://www.google.com/maps/dir/?api=1&destination=${point ?? text}` },
    { name: 'Waze', href: point ? `https://waze.com/ul?ll=${point}&navigate=yes` : `https://waze.com/ul?q=${text}&navigate=yes` },
  ]
}
