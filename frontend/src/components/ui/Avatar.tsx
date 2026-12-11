import { useState } from 'react'

interface AvatarProps {
  name: string
  src?: string | null
  size?: number
}

/** Shows the image, or the person's initials when there is no image (or it fails to load). */
export function Avatar({ name, src, size = 36 }: AvatarProps) {
  const [failed, setFailed] = useState(false)
  const initials = name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')

  return src && !failed ? (
    <img
      src={src}
      alt={name}
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <div className="flex shrink-0 items-center justify-center rounded-full bg-green-100 text-xs font-semibold text-green-800" style={{ width: size, height: size }}>
      {initials}
    </div>
  )
}
