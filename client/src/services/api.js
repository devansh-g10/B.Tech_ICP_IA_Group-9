import axios from 'axios'

export const api = axios.create({ baseURL: '/api/v1', timeout: 10000 })

export function errorMessage(error) {
  const response = error.response?.data?.error
  return response?.details?.[0]?.message || response?.message || 'The arena server is unavailable. Try again shortly.'
}
