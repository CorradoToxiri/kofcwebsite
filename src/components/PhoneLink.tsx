import { telHref } from '@/lib/utils/phone'

// A displayed phone number as a tap-to-call link:
// <PhoneLink number="(201) 327-1313" /> -> <a href="tel:+12013271313">(201) 327-1313</a>
export default function PhoneLink({
  number,
  className,
  style,
}: {
  number: string
  className?: string
  style?: React.CSSProperties
}) {
  return (
    <a href={telHref(number)} className={className} style={style}>
      {number}
    </a>
  )
}
