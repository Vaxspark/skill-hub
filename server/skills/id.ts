/**
 * Skill ID generation rules.
 *
 * Format:
 * - GitHub root:    owner__repo
 * - GitHub subdir:  owner__repo__subdir-tail
 * - Local:          local__sanitized-name
 * - Discovered:     discovered__agent__sanitized-name
 * - Conflict:       append __<short-hash>
 */
import crypto from 'crypto'
import type { SkillSource } from './types.js'

function sanitize(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_\-]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
}

function shortHash(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 6)
}

export function generateSkillId(source: SkillSource, fallbackName?: string): string {
  let id = ''

  switch (source.type) {
    case 'github': {
      const owner = sanitize(source.owner)
      const repo = sanitize(source.repo)
      if (source.subdir) {
        const subdirTail = sanitize(source.subdir.split('/').pop() || source.subdir)
        id = `${owner}__${repo}__${subdirTail}`
      } else {
        id = `${owner}__${repo}`
      }
      break
    }
    case 'local': {
      const name = sanitize(fallbackName || source.path.split(/[\\/]/).pop() || 'skill')
      id = `local__${name}`
      break
    }
    case 'discovered': {
      const agent = sanitize(source.agent || 'unknown')
      const name = sanitize(fallbackName || source.path.split(/[\\/]/).pop() || 'skill')
      id = `discovered__${agent}__${name}`
      break
    }
    case 'manual': {
      const name = sanitize(fallbackName || 'skill')
      id = `local__${name}`
      break
    }
  }

  if (!id) {
    id = `skill__${shortHash(JSON.stringify(source) + (fallbackName || ''))}`
  }

  // Safety: no path traversal, no empty
  id = id.replace(/\.\./g, '').replace(/[/\\]/g, '-')
  if (!id || id === '__') {
    id = `skill__${shortHash(Date.now().toString())}`
  }

  return id
}

/**
 * Add a disambiguation suffix to an ID that conflicts with an existing one.
 */
export function disambiguateId(baseId: string, seed: string): string {
  return `${baseId}__${shortHash(seed)}`
}
