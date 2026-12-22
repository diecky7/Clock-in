import apple from '../assets/maps/apple.png'
import google from '../assets/maps/google.png'
import waze from '../assets/maps/waze.png'

const SRC = { 'Apple Maps': apple, 'Google Maps': google, Waze: waze } as const

/** The picture on each "open in map app" button. */
export default function MapAppIcon({ name }: { name: keyof typeof SRC }) {
  return <img src={SRC[name]} alt="" className="size-10 rounded-[9px] dark:ring-1 dark:ring-white/40" />
}
