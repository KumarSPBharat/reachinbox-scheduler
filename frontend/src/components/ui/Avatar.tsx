interface AvatarProps {
  name: string
  src?: string | null
  size?: number
}

/** Shows the image, or the person's initials when there is no image. */
export function Avatar({ name, src, size = 36 }: AvatarProps) {
  const initials = name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
  return src ? (
    <img src={src} alt={name} width={size} height={size} referrerPolicy="no-referrer" className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <div className="flex shrink-0 items-center justify-center rounded-full bg-green-100 text-xs font-semibold text-green-800" style={{ width: size, height: size }}>
      {initials}
    </div>
  )
}
