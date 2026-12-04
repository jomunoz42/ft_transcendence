import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import SearchPage from '../src/pages/SearchPage.tsx'
import {
  button,
  json,
  lastParams,
  mockServer,
  multiPage,
  result,
  searchCalls,
  song,
} from './searchTestUtils.ts'

const user = { id: 1, display_name: 'Listener' }

function renderSearch(onSessionExpired = vi.fn()) {
  return render(<SearchPage user={user} onSessionExpired={onSessionExpired} />)
}

describe('advanced catalog search', () => {
  it('loads the catalog page in server order with authoritative identities', async () => {
    const fetch = mockServer(() => json(result({
      items: [song(2, 'Zebra'), song(1, 'Alpha')],
      total: 2,
    })))

    renderSearch()
    await screen.findByText('2 songs found')

    expect(screen.getAllByRole('listitem').map((row) => {
      return row.querySelector('strong')?.textContent
    })).toEqual(['Zebra', 'Alpha'])
    expect(screen.getAllByText('Album unknown')).toHaveLength(2)
    expect(lastParams(fetch).get('page')).toBe('1')
    expect(lastParams(fetch).get('page_size')).toBe('20')
    expect(searchCalls(fetch)[0][1]?.credentials).toBe('include')
    expect(button('Previous').disabled).toBe(true)
    expect(button('Next').disabled).toBe(true)
  })

  it('submits every trimmed filter and clears them', async () => {
    const fetch = mockServer()
    const browser = userEvent.setup()

    renderSearch()
    await screen.findByText('1 song found')
    await browser.type(screen.getByLabelText('Search title, artist or album'), '  100% & more  ')
    await browser.type(screen.getByLabelText('Artist'), '  A/B  ')
    await browser.type(screen.getByLabelText('Album'), '  Night + Day  ')
    await browser.type(screen.getByLabelText('Provider'), '  manual  ')
    await browser.click(button('Search'))
    await waitFor(() => expect(searchCalls(fetch)).toHaveLength(2))

    expect(Object.fromEntries(lastParams(fetch))).toMatchObject({
      q: '100% & more',
      artist: 'A/B',
      album: 'Night + Day',
      provider: 'manual',
      page: '1',
    })

    await browser.click(button('Clear filters'))
    await waitFor(() => expect(lastParams(fetch).has('provider')).toBe(false))
    expect(screen.getByLabelText<HTMLInputElement>('Artist').value).toBe('')
  })

  it('keeps unsubmitted edits separate from active filters', async () => {
    const fetch = mockServer()
    const browser = userEvent.setup()

    renderSearch()
    await screen.findByText('Applied filters:')
    await browser.type(screen.getByLabelText('Artist'), 'Demo Ensemble')
    expect(searchCalls(fetch)).toHaveLength(1)

    await browser.click(button('Search'))
    await waitFor(() => expect(lastParams(fetch).get('artist')).toBe('Demo Ensemble'))
    await browser.clear(screen.getByLabelText('Artist'))
    await browser.type(screen.getByLabelText('Artist'), 'Demo Quartet')
    await browser.selectOptions(screen.getByLabelText('Sort by'), 'artist')
    await waitFor(() => expect(lastParams(fetch).get('sort')).toBe('artist'))
    expect(lastParams(fetch).get('artist')).toBe('Demo Ensemble')
    expect(screen.getByText('Applied filters:').parentElement?.textContent)
      .toBe('Applied filters: Artist: Demo Ensemble')
  })

  it('uses server totals for pagination', async () => {
    const fetch = mockServer(multiPage)
    const browser = userEvent.setup()

    renderSearch()
    await screen.findByText('Page 1 of 2')
    await browser.click(button('Next'))
    await screen.findByText('Page 2 of 2')

    const status = screen.getByRole('status')

    expect(status.getAttribute('aria-live')).toBe('polite')
    expect(status.getAttribute('aria-atomic')).toBe('true')
    expect(status.textContent).toBe('21 songs found · Page 2 of 2')
    expect(lastParams(fetch).get('page')).toBe('2')
    expect(button('Next').disabled).toBe(true)
    expect(button('Previous').disabled).toBe(false)
  })

  it.each([
    ['Sort by', 'artist', 'sort'],
    ['Sort by', 'created_at', 'sort'],
    ['Direction', 'desc', 'order'],
    ['Results per page', '10', 'page_size'],
  ])('changing %s resets to page one', async (label, value, parameter) => {
    const fetch = mockServer(multiPage)
    const browser = userEvent.setup()

    renderSearch()
    await screen.findByText('Page 1 of 2')
    await browser.click(button('Next'))
    await screen.findByText('Page 2 of 2')
    await browser.selectOptions(screen.getByLabelText(label), value)
    await waitFor(() => expect(lastParams(fetch).get(parameter)).toBe(value))
    expect(lastParams(fetch).get('page')).toBe('1')
  })

  it('shows loading and empty states without enabling pagination', async () => {
    let resolve!: (response: Response) => void

    mockServer(() => new Promise<Response>((done) => {
      resolve = done
    }))
    renderSearch()

    expect(screen.getByText('Loading songs…')).toBeTruthy()
    expect(button('Next').disabled).toBe(true)
    await act(async () => resolve(json(result({ items: [], total: 0, total_pages: 0 }))))
    expect(screen.getByText('0 songs found')).toBeTruthy()
    expect(screen.getByText(/No songs match/)).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Search results' })).toBeNull()
  })

  it('handles a page emptied by a catalog change and allows returning', async () => {
    mockServer((params) => {
      if (Number(params.get('page')) === 1) return multiPage(params)

      return json(result({ items: [], page: 2 }))
    })
    const browser = userEvent.setup()

    renderSearch()
    await screen.findByText('Page 1 of 2')
    await browser.click(button('Next'))
    await screen.findByText(/This page is empty/)
    expect(button('Previous').disabled).toBe(false)
    expect(button('Next').disabled).toBe(true)
  })

  it('renders errors and retries without claiming empty results', async () => {
    let failing = true

    mockServer(() => {
      if (failing) return json({ detail: 'Search temporarily unavailable' }, 503)

      return json(result())
    })
    const browser = userEvent.setup()

    renderSearch()
    expect((await screen.findByRole('alert')).textContent)
      .toContain('Search temporarily unavailable')
    expect(screen.queryByText(/No songs match/)).toBeNull()
    failing = false
    await browser.click(button('Retry'))
    await screen.findByText('1 song found')
  })

  it('shows backend validation errors', async () => {
    mockServer(() => json({
      detail: [{
        loc: ['query', 'q'],
        msg: 'String should have at most 200 characters',
      }],
    }, 422))

    renderSearch()

    expect((await screen.findByRole('alert')).textContent)
      .toContain('q: String should have at most 200 characters')
  })

  it('hands expired sessions back to the app', async () => {
    mockServer(() => json({ detail: 'Unauthorized' }, 401))
    const onSessionExpired = vi.fn()

    renderSearch(onSessionExpired)
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce())
  })

  it('aborts superseded searches and ignores stale responses', async () => {
    const pending: {
      resolve: (value: Response) => void
      reject: (reason: Error) => void
    }[] = []
    const fetch = mockServer(() => new Promise<Response>((resolve, reject) => {
      pending.push({ resolve, reject })
    }))
    const browser = userEvent.setup()
    const view = renderSearch()

    await browser.selectOptions(screen.getByLabelText('Direction'), 'desc')
    await browser.selectOptions(screen.getByLabelText('Sort by'), 'artist')
    expect(searchCalls(fetch)[0][1]?.signal?.aborted).toBe(true)
    await act(async () => pending[2].resolve(json(result({
      items: [song(3, 'Current result')],
    }))))
    await act(async () => pending[0].resolve(json(result({
      items: [song(1, 'Stale result')],
    }))))
    await act(async () => pending[1].reject(new Error('Stale failure')))
    expect(screen.getByText('Current result')).toBeTruthy()
    expect(screen.queryByText('Stale result')).toBeNull()
    view.unmount()
    expect(searchCalls(fetch)[2][1]?.signal?.aborted).toBe(true)
  })
})
