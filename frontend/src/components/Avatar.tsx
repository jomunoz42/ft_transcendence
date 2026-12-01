import type { SyntheticEvent } from 'react'

import { initialsFor } from '../lib/format.ts'

type AvatarProps = {
  displayName: string
  avatarUrl?: string | null
  className?: string
}

function hideBrokenImage(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.hidden = true
}

export default function Avatar({
  displayName,
  avatarUrl,
  className = '',
}: AvatarProps) {
  let avatarClassName = 'avatar'

  if (className) {
    avatarClassName += ` ${className}`
  }

  return (
    <span className={avatarClassName} aria-hidden="true">
      <span>{initialsFor(displayName)}</span>

      {avatarUrl && (
        <img
          key={avatarUrl}
          src={avatarUrl}
          alt=""
          onError={hideBrokenImage}
        />
      )}
    </span>
  )
}
