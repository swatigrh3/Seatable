export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

let csrfToken = ''

async function request(path, options = {}) {
  let response
  try {
    const method = (options.method || 'GET').toUpperCase()
    const headers = { 'Content-Type': 'application/json', ...options.headers }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken && !headers['X-CSRF-Token']) {
      headers['X-CSRF-Token'] = csrfToken
    }
    response = await fetch(path, {
      ...options,
      credentials: 'same-origin',
      headers,
    })
  } catch {
    throw new Error('Cannot reach the Seatable API. Check that the backend is running, then retry.')
  }

  const body = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/auth/me' && path !== '/api/auth/login') {
      window.dispatchEvent(new Event('seatable:session-expired'))
    }
    throw new ApiError(body?.detail || `The request failed (${response.status}). Please retry.`, response.status)
  }
  if (body?.csrf_token) csrfToken = body.csrf_token
  return body
}

export const api = {
  health: () => request('/api/health'),
  currentAccount: () => request('/api/auth/me'),
  registerAccount: (body) => request('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body) => request('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  logout: async () => {
    const result = await request('/api/auth/logout', { method: 'POST' })
    csrfToken = ''
    return result
  },
  journeys: () => request('/api/journeys'),
  journey: (id) => request(`/api/journeys/${encodeURIComponent(id)}`),
  demoPassengers: () => request('/api/passengers/demo'),
  myPassengers: () => request('/api/passengers/mine'),
  passenger: (id) => request(`/api/passengers/${encodeURIComponent(id)}`),
  seats: (journeyId) => request(`/api/journeys/${encodeURIComponent(journeyId)}/seats`),
  stops: (journeyId) => request(`/api/journeys/${encodeURIComponent(journeyId)}/stops`),
  matches: (id) => request(`/api/matches/${encodeURIComponent(id)}`),
  requests: (id) => request(`/api/requests/${encodeURIComponent(id)}`),
  history: (id) => request(`/api/history/${encodeURIComponent(id)}`),
  activity: (id) => request(`/api/activity/${encodeURIComponent(id)}`),
  notifications: (id) => request(`/api/notifications/${encodeURIComponent(id)}`),
  markNotificationRead: (id) => request(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
  markAllNotificationsRead: (id) => request(`/api/notifications/${encodeURIComponent(id)}/read-all`, { method: 'POST' }),
  registerPassenger: (body) => request('/api/passengers', { method: 'POST', body: JSON.stringify(body) }),
  createRequest: (body) => request('/api/requests', { method: 'POST', body: JSON.stringify(body) }),
  acceptRequest: (requestId, passengerId) => request(`/api/requests/${encodeURIComponent(requestId)}/accept`, { method: 'POST', body: JSON.stringify({ passenger_id: passengerId }) }),
  rejectRequest: (requestId, passengerId) => request(`/api/requests/${encodeURIComponent(requestId)}/reject`, { method: 'POST', body: JSON.stringify({ passenger_id: passengerId }) }),
  cancelRequest: (requestId, passengerId) => request(`/api/requests/${encodeURIComponent(requestId)}/cancel`, { method: 'POST', body: JSON.stringify({ passenger_id: passengerId }) }),
  confirmRequest: (requestId, passengerId) => request(`/api/requests/${encodeURIComponent(requestId)}/confirm`, { method: 'POST', body: JSON.stringify({ passenger_id: passengerId }) }),
  updatePreferences: (id, body) => request(`/api/preferences/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(body) }),
  resetDemo: () => request('/api/demo/reset', { method: 'POST', body: JSON.stringify({ confirm: true }) }),
}

export function formatDate(value) {
  if (!value) return 'Date to be confirmed'
  return new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${value}T12:00:00`))
}

export function formatTime(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(value))
}
