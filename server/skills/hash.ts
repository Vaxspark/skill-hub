/**
 * File hashing for skill directories.
 * Uses SHA-256, outputs hex. Keys are sorted relative paths.
 */
import fs from 'fs/promises'
import path from 'path'
import crypto from 'crypto'

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'target',
  '__pycache__', '.pytest_cache', '.venv', 'venv', 'env',
  '.DS_Store', 'coverage', '.next', '.nuxt',
])

const SKIP_FILES = new Set(['.DS_Store', 'Thumbs.db'])

export async function hashFile(filePath: string): Promise<string> {
  const content = await fs.readFile(filePath)
  return crypto.createHash('sha256').update(content).digest('hex')
}

export async function hashSkillDir(dir: string): Promise<Record<string, string>> {
  const hashes: Record<string, string> = {}

  async function walk(currentDir: string, prefix: string) {
    let entries: string[]
    try {
      entries = await fs.readdir(currentDir)
    } catch {
      return
    }

    entries.sort()

    for (const entry of entries) {
      if (SKIP_DIRS.has(entry) || SKIP_FILES.has(entry)) continue
      if (entry.endsWith('.pyc') || entry.endsWith('.sqlite') || entry.endsWith('.db')) continue

      const full = path.join(currentDir, entry)
      const rel = prefix ? `${prefix}/${entry}` : entry

      let st
      try {
        st = await fs.lstat(full)
      } catch {
        continue
      }

      if (st.isSymbolicLink()) continue

      if (st.isDirectory()) {
        await walk(full, rel)
      } else if (st.isFile()) {
        try {
          hashes[rel] = await hashFile(full)
        } catch { /* skip unreadable files */ }
      }
    }
  }

  await walk(dir, '')
  return hashes
}
