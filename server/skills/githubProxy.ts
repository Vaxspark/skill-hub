/**
 * GitHub Proxy/Mirror Support
 *
 * Allows users to configure a GitHub mirror via environment variables,
 * supporting scenarios where github.com is not directly accessible.
 *
 * Priority:
 * 1. GITHUB_MIRROR env (e.g. "https://ghproxy.com/https://github.com")
 * 2. GITHUB_BASE_URL env (e.g. "https://github.mycompany.com")
 * 3. Auto-detect common proxy prefixes
 * 4. Default: https://github.com
 */

const KNOWN_MIRRORS = [
  'https://ghproxy.com/https://github.com',
  'https://mirror.ghproxy.com/https://github.com',
  'https://gh-proxy.com/https://github.com',
  'https://github.moeyy.xyz/https://github.com',
]

let cachedBaseUrl: string | null = null

export function getGithubBaseUrl(): string {
  if (cachedBaseUrl) return cachedBaseUrl

  const mirror = process.env.GITHUB_MIRROR
  if (mirror) {
    cachedBaseUrl = mirror.replace(/\/+$/, '')
    return cachedBaseUrl
  }

  const baseUrl = process.env.GITHUB_BASE_URL
  if (baseUrl) {
    cachedBaseUrl = baseUrl.replace(/\/+$/, '')
    return cachedBaseUrl
  }

  cachedBaseUrl = 'https://github.com'
  return cachedBaseUrl
}

export function getGithubApiUrl(): string {
  const base = getGithubBaseUrl()
  if (base === 'https://github.com') {
    return 'https://api.github.com'
  }
  // GitHub Enterprise or proxy
  return base.replace(/\/+$/, '') + '/api/v3'
}

/**
 * Resolve a download URL with proxy/mirror prefix.
 * e.g. resolveDownloadUrl("https://github.com/owner/repo/archive/abc.zip")
 *   → "https://ghproxy.com/https://github.com/owner/repo/archive/abc.zip"
 */
export function resolveDownloadUrl(originalUrl: string): string {
  const base = getGithubBaseUrl()
  if (base === 'https://github.com') return originalUrl
  // If the mirror is a prefix-style proxy (ghproxy.com/https://github.com)
  if (base.includes('github.com')) {
    return originalUrl.replace('https://github.com', base)
  }
  // If it's a different host entirely (GitHub Enterprise)
  return originalUrl.replace('https://github.com', base)
}

/**
 * Test connectivity to configured GitHub endpoint.
 */
export async function testGithubConnectivity(): Promise<{
  ok: boolean
  url: string
  latencyMs: number
  error?: string
}> {
  const apiUrl = getGithubApiUrl()
  const start = Date.now()
  try {
    const res = await fetch(`${apiUrl}/rate_limit`, {
      headers: { 'User-Agent': 'skill-hub' },
      signal: AbortSignal.timeout(10_000),
    })
    return {
      ok: res.ok,
      url: apiUrl,
      latencyMs: Date.now() - start,
      error: res.ok ? undefined : `HTTP ${res.status}`,
    }
  } catch (err: any) {
    return {
      ok: false,
      url: apiUrl,
      latencyMs: Date.now() - start,
      error: err?.message || 'Connection failed',
    }
  }
}

/**
 * Auto-detect fastest mirror (called on demand, not at startup).
 */
export async function detectFastestMirror(): Promise<string | null> {
  const candidates = ['https://github.com', ...KNOWN_MIRRORS]
  const results: { url: string; latency: number }[] = []

  await Promise.allSettled(
    candidates.map(async (url) => {
      const testUrl = url.includes('api.github.com')
        ? url
        : url === 'https://github.com'
          ? 'https://api.github.com/rate_limit'
          : `${url}/rate_limit`
      const start = Date.now()
      try {
        const res = await fetch(testUrl, {
          headers: { 'User-Agent': 'skill-hub' },
          signal: AbortSignal.timeout(5_000),
        })
        if (res.ok) {
          results.push({ url, latency: Date.now() - start })
        }
      } catch { /* skip unavailable */ }
    }),
  )

  if (results.length === 0) return null
  results.sort((a, b) => a.latency - b.latency)
  return results[0].url
}

export function clearCachedUrl(): void {
  cachedBaseUrl = null
}
