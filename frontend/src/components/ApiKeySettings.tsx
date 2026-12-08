import { useEffect, useState, type FormEvent } from 'react'

import { getErrorMessage } from '../lib/api.ts'
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
  type ApiKeyRecord,
  type CreatedApiKey,
} from '../lib/apiKeysApi.ts'
import SectionHeading from './SectionHeading.tsx'

function timestamp(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Time unavailable'
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export default function ApiKeySettings() {
  const [keys, setKeys] = useState<ApiKeyRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [loadVersion, setLoadVersion] = useState(0)
  const [label, setLabel] = useState('')
  const [creating, setCreating] = useState(false)
  const [revokingId, setRevokingId] = useState<number | null>(null)
  const [pendingRevokeId, setPendingRevokeId] = useState<number | null>(null)
  const [createdKey, setCreatedKey] = useState<CreatedApiKey | null>(null)
  const [actionMessage, setActionMessage] = useState('')
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    const request = new AbortController()

    void listApiKeys(request.signal).then((loadedKeys) => {
      if (request.signal.aborted) return
      setKeys(loadedKeys)
      setLoadError('')
    }).catch((reason: unknown) => {
      if (request.signal.aborted) return
      setLoadError(getErrorMessage(reason, 'Could not load API keys.'))
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false)
    })

    return () => request.abort()
  }, [loadVersion])

  function retryLoad() {
    if (creating) return
    setLoading(true)
    setLoadError('')
    setLoadVersion((version) => version + 1)
  }

  async function createKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Until the list loads, a new key would have no visible row to revoke it from.
    if (loading || loadError || creating || createdKey !== null) return

    const cleanLabel = label.trim()
    if (!cleanLabel) {
      setActionError('Enter a label for this API key.')
      return
    }

    setCreating(true)
    setActionMessage('')
    setActionError('')
    try {
      const created = await createApiKey(cleanLabel)
      const metadata: ApiKeyRecord = {
        id: created.id,
        label: created.label,
        created_at: created.created_at,
        last_used_at: created.last_used_at,
        revoked_at: created.revoked_at,
      }
      setKeys((currentKeys) => [metadata, ...currentKeys])
      setCreatedKey(created)
      setLabel('')
      setActionMessage('API key created.')
    } catch (reason) {
      setActionError(getErrorMessage(reason, 'Could not create an API key.'))
    } finally {
      setCreating(false)
    }
  }

  async function copyKey() {
    if (createdKey === null) return
    if (!navigator.clipboard) {
      setActionError('Copy is unavailable. Select and copy the API key manually.')
      return
    }

    try {
      await navigator.clipboard.writeText(createdKey.key)
      setActionError('')
      setActionMessage('API key copied.')
    } catch {
      setActionError('Could not copy the API key. Select and copy it manually.')
    }
  }

  async function revokeKey(key: ApiKeyRecord) {
    if (revokingId !== null || key.revoked_at !== null) return

    setRevokingId(key.id)
    setActionMessage('')
    setActionError('')
    try {
      await revokeApiKey(key.id)
      const revokedAt = new Date().toISOString()
      setKeys((currentKeys) => currentKeys.map((currentKey) => {
        if (currentKey.id === key.id) return { ...currentKey, revoked_at: revokedAt }
        return currentKey
      }))
      if (createdKey?.id === key.id) setCreatedKey(null)
      setPendingRevokeId(null)
      setActionMessage('API key revoked.')
    } catch (reason) {
      setActionError(getErrorMessage(reason, 'Could not revoke this API key.'))
    } finally {
      setRevokingId(null)
    }
  }

  function renderCreatedKey() {
    if (createdKey === null) return null

    return (
      <div className="api-key-secret" role="status">
        <strong>Save this key now</strong>
        <p>This API key will not be shown again.</p>
        <label className="field-label">
          New API key
          <input
            readOnly
            value={createdKey.key}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
        <div className="api-key-actions">
          <button className="button button-dark" type="button" onClick={() => void copyKey()}>
            Copy API key
          </button>
          <button className="button button-outline" type="button" onClick={() => setCreatedKey(null)}>
            I saved it
          </button>
        </div>
      </div>
    )
  }

  function renderKeyActions(key: ApiKeyRecord) {
    if (key.revoked_at !== null) return null

    if (pendingRevokeId === key.id) {
      return (
        <div className="api-key-actions">
          <button
            className="button button-dark"
            type="button"
            disabled={revokingId !== null}
            aria-label={`Confirm revoke ${key.label}`}
            onClick={() => void revokeKey(key)}
          >
            Confirm revoke
          </button>
          <button
            className="text-button"
            type="button"
            disabled={revokingId !== null}
            onClick={() => setPendingRevokeId(null)}
          >
            Cancel
          </button>
        </div>
      )
    }

    return (
      <button
        className="text-button"
        type="button"
        disabled={revokingId !== null}
        aria-label={`Revoke ${key.label}`}
        onClick={() => setPendingRevokeId(key.id)}
      >
        Revoke
      </button>
    )
  }

  function renderKeys() {
    if (loading) return <p className="social-state" role="status">Loading API keys…</p>
    if (loadError) {
      return (
        <div className="api-key-load-error" role="alert">
          <p>{loadError}</p>
          <button className="button button-outline" type="button" disabled={creating} onClick={retryLoad}>
            Try again
          </button>
        </div>
      )
    }
    if (keys.length === 0) return <p className="social-state">No API keys yet.</p>

    return (
      <ul className="api-key-list" aria-label="Your API keys">
        {keys.map((key) => {
          let status = 'Active'
          if (key.revoked_at !== null) status = 'Revoked'

          let lastUsed = 'Never used'
          if (key.last_used_at !== null) lastUsed = timestamp(key.last_used_at)

          return (
            <li className="api-key-item" key={key.id}>
              <div>
                <div className="api-key-title">
                  <strong>{key.label}</strong>
                  <span>{status}</span>
                </div>
                <small>Created {timestamp(key.created_at)} · Last used {lastUsed}</small>
              </div>
              {renderKeyActions(key)}
            </li>
          )
        })}
      </ul>
    )
  }

  const createLocked = loading || loadError !== '' || creating || createdKey !== null
  let createButtonText = 'Create API key'
  if (creating) createButtonText = 'Creating…'

  return (
    <section className="card settings-card settings-api-card" aria-busy={creating || revokingId !== null}>
      <SectionHeading eyebrow="DEVELOPER ACCESS" title="API keys" />
      <p className="api-key-intro">
        Use an API key with the secured public API. Treat it like a password and revoke it if exposed.
        {' '}<a href="/api/public/v1/docs" target="_blank" rel="noreferrer">Open API documentation</a>.
      </p>

      <form className="api-key-form" onSubmit={createKey}>
        <label className="field-label">
          Key label
          <input
            value={label}
            maxLength={100}
            disabled={createLocked}
            placeholder="Example: CI deploy"
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <button
          className="button button-dark"
          type="submit"
          disabled={createLocked || !label.trim()}
        >
          {createButtonText}
        </button>
      </form>

      {renderCreatedKey()}
      {actionMessage && <p className="settings-save-message" role="status">{actionMessage}</p>}
      {actionError && <p className="settings-save-message" role="alert">{actionError}</p>}
      {renderKeys()}
    </section>
  )
}
