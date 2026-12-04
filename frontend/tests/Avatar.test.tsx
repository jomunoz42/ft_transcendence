import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import Avatar from '../src/components/Avatar.tsx'

it('keeps initials as the fallback when an avatar cannot load', () => {
  const view = render(
    <Avatar
      displayName="Alice Listener"
      avatarUrl="/api/v1/avatars/1?v=broken"
    />,
  )
  const image = view.container.querySelector('img')

  expect(image).not.toBeNull()
  expect(screen.getByText('AL')).toBeTruthy()

  fireEvent.error(image as HTMLImageElement)

  expect(image?.hidden).toBe(true)
  expect(screen.getByText('AL')).toBeTruthy()
})
