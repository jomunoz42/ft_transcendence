import {
  useRef,
  useState,
  type ChangeEvent,
} from 'react'

import {
  ApiError,
  api,
  getErrorMessage,
} from '../lib/api.ts'
import Avatar from './Avatar.tsx'
import SectionHeading from './SectionHeading.tsx'

const DEFAULT_AVATAR_URL = '/api/v1/avatars/default'
const MAX_AVATAR_BYTES = 2 * 1024 * 1024
const ACCEPTED_AVATAR_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
])

type AvatarResponse = {
  avatar_url: string
}

type AvatarSettingsProps = {
  displayName: string
  avatarUrl?: string | null
  onAvatarChange: (avatarUrl: string) => void
}

function avatarErrorMessage(reason: unknown) {
  if (reason instanceof ApiError) {
    if (reason.status === 413) {
      return 'Choose an image up to 2 MB and 25 million pixels.'
    }

    if (reason.status === 415) {
      return 'Choose a PNG, JPEG or WebP image.'
    }
  }

  return getErrorMessage(reason, 'Could not update your avatar.')
}

function validateAvatar(file: File) {
  if (!ACCEPTED_AVATAR_TYPES.has(file.type)) {
    return 'Choose a PNG, JPEG or WebP image.'
  }

  if (file.size === 0) {
    return 'Choose a non-empty image.'
  }

  if (file.size > MAX_AVATAR_BYTES) {
    return 'Choose an image up to 2 MB.'
  }

  return ''
}

export default function AvatarSettings({
  displayName,
  avatarUrl,
  onAvatarChange,
}: AvatarSettingsProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [messageIsError, setMessageIsError] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  let uploadLabel = 'Upload avatar'
  let hasCustomAvatar = false

  if (avatarUrl && avatarUrl !== DEFAULT_AVATAR_URL) {
    uploadLabel = 'Replace avatar'
    hasCustomAvatar = true
  }

  if (busy) {
    uploadLabel = 'Updating…'
  }

  function clearSelection() {
    setSelectedFile(null)

    if (fileInputRef.current !== null) {
      fileInputRef.current.value = ''
    }
  }

  function showError(errorMessage: string) {
    setMessage(errorMessage)
    setMessageIsError(true)
  }

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]

    if (!file) {
      clearSelection()
      return
    }

    const validationMessage = validateAvatar(file)

    if (validationMessage) {
      clearSelection()
      showError(validationMessage)
      return
    }

    setSelectedFile(file)
    setMessage(`${file.name} is ready to upload.`)
    setMessageIsError(false)
  }

  async function uploadAvatar() {
    if (selectedFile === null || busy) {
      return
    }

    const formData = new FormData()
    formData.append('file', selectedFile)
    setBusy(true)
    setMessage('')

    try {
      const response = await api<AvatarResponse>(
        '/api/v1/profiles/me/avatar',
        {
          method: 'PUT',
          body: formData,
        },
      )

      onAvatarChange(response.avatar_url)
      clearSelection()
      setMessage('Avatar updated.')
      setMessageIsError(false)
    } catch (reason) {
      showError(avatarErrorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  async function removeAvatar() {
    if (!hasCustomAvatar || busy) {
      return
    }

    setBusy(true)
    setMessage('')

    try {
      const response = await api<AvatarResponse>(
        '/api/v1/profiles/me/avatar',
        { method: 'DELETE' },
      )

      onAvatarChange(response.avatar_url)
      clearSelection()
      setMessage('Avatar removed.')
      setMessageIsError(false)
    } catch (reason) {
      showError(avatarErrorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  function renderMessage() {
    if (!message) {
      return null
    }

    if (messageIsError) {
      return (
        <p className="form-error avatar-settings-message" role="alert">
          {message}
        </p>
      )
    }

    return (
      <p className="settings-save-message avatar-settings-message" role="status">
        {message}
      </p>
    )
  }

  return (
    <section className="card settings-card">
      <SectionHeading eyebrow="YOUR IMAGE" title="Profile avatar" />

      <div className="avatar-settings-preview">
        <Avatar
          displayName={displayName}
          avatarUrl={avatarUrl}
          className="avatar-profile"
        />

        <p>
          PNG, JPEG or WebP. Maximum 2 MB.
        </p>
      </div>

      <div className="avatar-settings-actions">
        <label className="button button-outline avatar-picker">
          Choose image
          <input
            ref={fileInputRef}
            className="avatar-file-input"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Choose an avatar image"
            disabled={busy}
            onChange={selectFile}
          />
        </label>

        <button
          className="button button-dark"
          type="button"
          disabled={selectedFile === null || busy}
          onClick={() => {
            void uploadAvatar()
          }}
        >
          {uploadLabel}
        </button>

        <button
          className="button button-outline"
          type="button"
          disabled={!hasCustomAvatar || busy}
          onClick={() => {
            void removeAvatar()
          }}
        >
          Remove avatar
        </button>
      </div>

      {renderMessage()}
    </section>
  )
}
