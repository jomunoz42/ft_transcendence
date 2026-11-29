import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import SearchPage from '../src/pages/SearchPage.tsx'
import {
  button, json, lastParams, mockServer, multiPage,
  result, searchCalls, song, submitSearch,
} from './searchTestUtils.ts'

vi.mock('../src/websocket/useWebSocket.ts', () => ({
  useWebSocket: () => ({ status: 'ready' }),
}))

describe('song search', () => {
  it('waits for a search and renders the authoritative server page in order', async () => {
    const fetch = mockServer(() => json(result({
      items: [song(2, 'Zebra'), song(1, 'Alpha'), song(3, 'Echo')],
      total: 3,
    })))
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={vi.fn()} />)

    expect(searchCalls(fetch)).toHaveLength(0)
    expect(screen.getByText('Enter a title, artist or album to search.')).toBeTruthy()
    await submitSearch(user, 'a')
    await screen.findByText('3 songs found')
    expect(screen.getAllByRole('listitem').map((row) => row.querySelector('strong')?.textContent))
      .toEqual(['Zebra', 'Alpha', 'Echo'])
    expect(screen.getAllByText('Album unknown')).toHaveLength(3)
    expect(screen.queryByText(/Added /)).toBeNull()
    expect(lastParams(fetch).get('page')).toBe('1')
    expect(lastParams(fetch).get('page_size')).toBe('20')
    expect(searchCalls(fetch)[0][1]?.credentials).toBe('include')
    expect(button('Previous').disabled).toBe(true)
    expect(button('Next').disabled).toBe(true)
  })

  it('preserves server identities and totals for equivalent songs across pages', async () => {
    const fetch = mockServer((params) => {
      const page = Number(params.get('page'))
      const item = song(page, 'Duplicate')

      if (page === 2) item.provider = 'spotify'

      return json(result({ items: [item], page, total: 2, total_pages: 2 }))
    })
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={vi.fn()} />)

    await submitSearch(user, 'Duplicate')
    await screen.findByText('2 songs found')
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('manual')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Top 10/ })).toBeNull()

    await user.click(button('Next'))
    await screen.findByText('Page 2 of 2')
    expect(screen.getByText('spotify')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('2 songs found · Page 2 of 2')
    expect(searchCalls(fetch)).toHaveLength(2)
  })

  it('submits trimmed filters without a provider option and clears the search', async () => {
    const fetch = mockServer()
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={vi.fn()} />)
    await user.type(screen.getByLabelText('Search title, artist or album'), '  100% & more  ')
    await user.type(screen.getByLabelText('Artist'), '  A/B  ')
    await user.type(screen.getByLabelText('Album'), '  Night + Day  ')
    expect(screen.queryByLabelText('Provider')).toBeNull()
    expect(searchCalls(fetch)).toHaveLength(0)
    await user.click(button('Search'))
    await waitFor(() => expect(searchCalls(fetch)).toHaveLength(1))
    expect(Object.fromEntries(lastParams(fetch))).toMatchObject({
      q: '100% & more', artist: 'A/B', album: 'Night + Day', page: '1',
    })
    await user.click(button('Clear filters'))
    expect(searchCalls(fetch)).toHaveLength(1)
    expect(screen.getByLabelText<HTMLInputElement>('Artist').value).toBe('')
    expect(screen.getByText('Enter a title, artist or album to search.')).toBeTruthy()
  })

  it('keeps unsubmitted edits separate from the active search', async () => {
    const fetch = mockServer()
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={vi.fn()} />)

    await user.type(screen.getByLabelText('Artist'), 'Demo Ensemble')
    expect(searchCalls(fetch)).toHaveLength(0)

    await user.click(button('Search'))
    await waitFor(() => expect(lastParams(fetch).get('artist')).toBe('Demo Ensemble'))
    expect(screen.queryByText('Applied filters:')).toBeNull()
    await user.clear(screen.getByLabelText('Artist'))
    await user.type(screen.getByLabelText('Artist'), 'Demo Quartet')
    await user.selectOptions(screen.getByLabelText('Sort by'), 'artist')
    await waitFor(() => expect(lastParams(fetch).get('sort')).toBe('artist'))
    expect(lastParams(fetch).get('artist')).toBe('Demo Ensemble')

    await user.click(button('Search'))
    await waitFor(() => expect(lastParams(fetch).get('artist')).toBe('Demo Quartet'))
  })

  it('uses server totals to navigate pages and disables the last page button', async () => {
    const fetch = mockServer(multiPage)
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={vi.fn()} />)
    await submitSearch(user)
    await screen.findByText('Page 1 of 2')
    await user.click(button('Next'))
    await screen.findByText('Page 2 of 2')
    const status = screen.getByRole('status')
    expect(status.getAttribute('aria-live')).toBe('polite')
    expect(status.getAttribute('aria-atomic')).toBe('true')
    expect(status.textContent).toBe('21 songs found · Page 2 of 2')
    expect(status.textContent).not.toContain('Result page 2')
    expect(lastParams(fetch).get('page')).toBe('2')
    expect(screen.queryByText('Result page 1')).toBeNull()
    expect(button('Next').disabled).toBe(true)
    expect(button('Previous').disabled).toBe(false)
    await user.click(button('Previous'))
    await screen.findByText('Page 1 of 2')
  })

  it.each([
    ['Sort by', 'artist', 'sort'],
    ['Sort by', 'created_at', 'sort'],
    ['Direction', 'desc', 'order'],
    ['Results per page', '10', 'page_size'],
  ])('changing %s resets to page one', async (label, value, parameter) => {
    const fetch = mockServer(multiPage)
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={vi.fn()} />)
    await submitSearch(user)
    await screen.findByText('Page 1 of 2')
    await user.click(button('Next'))
    await screen.findByText('Page 2 of 2')
    await user.selectOptions(screen.getByLabelText(label), value)
    await waitFor(() => expect(lastParams(fetch).get(parameter)).toBe(value))
    expect(lastParams(fetch).get('page')).toBe('1')
  })

  it('applying filters resets the page and preserves sort and page size', async () => {
    const fetch = mockServer(multiPage)
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={vi.fn()} />)
    await submitSearch(user)
    await screen.findByText('Page 1 of 2')
    await user.selectOptions(screen.getByLabelText('Sort by'), 'artist')
    await user.selectOptions(screen.getByLabelText('Results per page'), '10')
    await screen.findByText('Page 1 of 3')
    await user.click(button('Next'))
    await screen.findByText('Page 2 of 3')
    await user.type(screen.getByLabelText('Artist'), 'Ensemble')
    await user.click(button('Search'))
    await screen.findByText('Page 1 of 3')
    expect(Object.fromEntries(lastParams(fetch))).toMatchObject({ artist: 'Ensemble', sort: 'artist', page_size: '10', page: '1' })
  })

  it('shows loading and empty states without enabling pagination', async () => {
    let resolve!: (response: Response) => void
    mockServer(() => new Promise<Response>((done) => { resolve = done }))
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={vi.fn()} />)
    await submitSearch(user, 'Song')
    expect(screen.getByText('Loading songs…')).toBeTruthy()
    expect(button('Next').disabled).toBe(true)
    await act(async () => resolve(json(result({ items: [], total: 0, total_pages: 0 }))))
    expect(screen.getByText('0 songs found')).toBeTruthy()
    expect(screen.getByText(/No songs match/)).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Search results' })).toBeNull()
    expect(button('Previous').disabled).toBe(true)
  })

  it('handles a page emptied by a catalog change and allows returning', async () => {
    mockServer((params) => {
      if (Number(params.get('page')) === 1) return multiPage(params)

      return json(result({ items: [], page: 2 }))
    })
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={vi.fn()} />)
    await submitSearch(user)
    await screen.findByText('Page 1 of 2')
    await user.click(button('Next'))
    await screen.findByText(/This page is empty/)
    expect(button('Previous').disabled).toBe(false)
    expect(button('Next').disabled).toBe(true)
  })

  it('renders errors and retries without claiming there were no results', async () => {
    let failing = true
    mockServer(() => {
      if (failing) return json({ detail: 'Search temporarily unavailable' }, 503)

      return json(result())
    })
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={vi.fn()} />)
    await submitSearch(user, 'Song')
    expect((await screen.findByRole('alert')).textContent).toContain('Search temporarily unavailable')
    expect(screen.queryByText(/No songs match/)).toBeNull()
    expect(button('Next').disabled).toBe(true)
    failing = false
    await user.click(button('Retry'))
    await screen.findByText('1 song found')
  })

  it('shows backend validation errors', async () => {
    mockServer(() => json({ detail: [{ loc: ['query', 'q'], msg: 'String should have at most 200 characters' }] }, 422))
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={vi.fn()} />)
    await submitSearch(user, 'Song')
    expect((await screen.findByRole('alert')).textContent).toContain('q: String should have at most 200 characters')
  })

  it('hands expired sessions back to the app', async () => {
    mockServer(() => json({ detail: 'Unauthorized' }, 401))
    const expired = vi.fn()
    const user = userEvent.setup()
    render(<SearchPage onSessionExpired={expired} />)
    await submitSearch(user, 'Song')
    await waitFor(() => expect(expired).toHaveBeenCalledOnce())
  })

  it('aborts superseded requests and ignores stale successes and failures', async () => {
    const pending: { resolve: (value: Response) => void; reject: (reason: Error) => void }[] = []
    const fetch = mockServer(() => new Promise<Response>((resolve, reject) => pending.push({ resolve, reject })))
    const expired = vi.fn()
    const user = userEvent.setup()
    const view = render(<SearchPage onSessionExpired={expired} />)
    await submitSearch(user)
    await user.selectOptions(screen.getByLabelText('Direction'), 'desc')
    await user.selectOptions(screen.getByLabelText('Sort by'), 'artist')
    expect(searchCalls(fetch)[0][1]?.signal?.aborted).toBe(true)
    await act(async () => pending[2].resolve(json(result({ items: [song(3, 'Current result')] }))))
    await act(async () => pending[0].resolve(json(result({ items: [song(1, 'Stale result')] }))))
    await act(async () => pending[1].reject(new Error('Stale failure')))
    expect(screen.getByText('Current result')).toBeTruthy()
    expect(screen.queryByText('Stale result')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(expired).not.toHaveBeenCalled()
    view.unmount()
    expect(searchCalls(fetch)[2][1]?.signal?.aborted).toBe(true)
  })
})
