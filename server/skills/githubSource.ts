/**
 * GitHub source URL/shorthand parsing.
 */

export interface ParsedGithubSource {
  owner: string
  repo: string
  ref?: string
  subdir?: string
  url: string
}

export function parseGithubSkillSource(input: string): ParsedGithubSource {
  if (!input || typeof input !== 'string') {
    throw new Error('Input must be a non-empty string')
  }

  const trimmed = input.trim()

  // Try as URL
  let url: URL | null = null
  try { url = new URL(trimmed) } catch {}

  if (url && (url.hostname === 'github.com' || url.hostname === 'www.github.com')) {
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '').split('/')
    if (parts.length < 2) throw new Error(`Invalid GitHub URL: cannot extract owner/repo from "${trimmed}"`)

    const owner = parts[0]
    const repo = parts[1]
    let ref: string | undefined
    let subdir: string | undefined

    // /tree/branch/path or /blob/branch/path
    if ((parts[2] === 'tree' || parts[2] === 'blob') && parts.length >= 4) {
      ref = parts[3]
      if (parts.length > 4) subdir = parts.slice(4).join('/')
    }

    validate(owner, repo)
    return { owner, repo, ref, subdir, url: `https://github.com/${owner}/${repo}` }
  }

  // Strip github: prefix
  let cleaned = trimmed.replace(/^github:/, '')

  // Handle owner/repo@ref format
  let ref: string | undefined
  const atIdx = cleaned.indexOf('@')
  if (atIdx > 0) {
    ref = cleaned.slice(atIdx + 1)
    cleaned = cleaned.slice(0, atIdx)
  }

  // Handle owner/repo//subdir format
  let subdir: string | undefined
  const doubleSlashIdx = cleaned.indexOf('//')
  if (doubleSlashIdx > 0) {
    subdir = cleaned.slice(doubleSlashIdx + 2)
    cleaned = cleaned.slice(0, doubleSlashIdx)
  }

  // Now cleaned should be owner/repo
  const parts = cleaned.split('/')
  if (parts.length < 2) {
    throw new Error(`Cannot parse GitHub source: "${input}". Expected owner/repo format.`)
  }

  const owner = parts[0]
  const repo = parts[1]

  // If there are more parts after repo (no // separator), treat as subdir
  if (parts.length > 2 && !subdir) {
    subdir = parts.slice(2).join('/')
  }

  validate(owner, repo)
  return { owner, repo, ref, subdir, url: `https://github.com/${owner}/${repo}` }
}

function validate(owner: string, repo: string): void {
  if (!owner || !repo) throw new Error('Owner and repo are required')
  if (!/^[a-zA-Z0-9._-]+$/.test(owner)) throw new Error(`Invalid GitHub owner: "${owner}"`)
  if (!/^[a-zA-Z0-9._-]+$/.test(repo)) throw new Error(`Invalid GitHub repo: "${repo}"`)
}
