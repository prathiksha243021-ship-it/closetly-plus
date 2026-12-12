export async function apiJson(url, options = {}) {
  let response
  try {
    response = await fetch(url, {
      credentials: 'include',
      ...options,
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(options.headers || {}),
      },
    })
  } catch {
    throw new Error('The server could not be reached. Please make sure the app is running and try again.')
  }

  let responseText
  try {
    responseText = await response.text()
  } catch {
    throw new Error('The server returned an unreadable response. Please try again.')
  }

  let data
  try {
    data = responseText ? JSON.parse(responseText) : {}
  } catch {
    data = null
  }

  if (!response.ok) {
    const responseMessage = typeof data?.error === 'string'
      ? data.error
      : typeof data?.message === 'string'
        ? data.message
        : ''
    const fallbackMessage = [404, 502, 503].includes(response.status)
      ? `The app server is unavailable or missing this API endpoint (HTTP ${response.status}).`
      : `The request failed with HTTP ${response.status}. Please try again.`
    const error = new Error(responseMessage || fallbackMessage)
    error.status = response.status
    error.code = data?.code
    throw error
  }

  if (!data || typeof data !== 'object') {
    throw new Error('The server returned an invalid response. Please refresh and try again.')
  }
  return data
}
