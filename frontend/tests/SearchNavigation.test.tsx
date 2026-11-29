import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import App from '../src/app/App.tsx'
import { mockServer } from './searchTestUtils.ts'

vi.mock('../src/websocket/useWebSocket.ts', () => ({
  useWebSocket: () => ({ status: 'ready' }),
}))

it('supports direct navigation and the sidebar Search link in the authenticated app', async () => {
  mockServer()
  window.history.replaceState({}, '', '/search')
  const user = userEvent.setup()
  render(<App />)

  await screen.findByRole('heading', { name: 'Search songs' })
  const nav = screen.getByRole('navigation', { name: 'Main navigation' })
  const searchLink = within(nav).getByRole('link', { name: 'Search' })

  expect(searchLink.getAttribute('aria-current')).toBe('page')
  await user.click(within(nav).getByRole('link', { name: 'Home' }))
  await screen.findByRole('heading', { name: 'Your Top 10' })
  await user.click(searchLink)
  await screen.findByRole('heading', { name: 'Search songs' })
  expect(window.location.pathname).toBe('/search')
})
