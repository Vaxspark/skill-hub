/**
 * Skill file filtering and copy.
 *
 * Only copies files relevant to the skill's runtime, skipping
 * build artifacts, version control, IDE configs, etc.
 */
import fs from 'fs/promises'
import path from 'path'
import type { CopySkillResult } from './types.js'

// ─── Configuration ───────────────────────────────────────────────────────────

const MUST_COPY_FILES = new Set(['SKILL.md', 'skill.md'])

const ALLOWED_ROOT_FILES = new Set([
  'requirements.txt', 'package.json', 'pyproject.toml', 'Cargo.toml',
  'go.mod', 'go.sum', 'uv.lock', 'pnpm-lock.yaml', 'yarn.lock',
  'package-lock.json', '.env.example', 'README.skill.md', '.cursorrules',
])

const ALLOWED_DIRS = new Set([
  'scripts', 'templates', 'data', 'fonts', 'examples', 'schemas',
])

const REFERENCE_ONLY_DIRS = new Set([
  'references', 'assets', 'images', 'media', 'docs',
])

const SKIP_DIRS = new Set([
  '.git', '.github', '.cursor', '.claude', '.codex', '.vscode', '.idea',
  'node_modules', 'target', 'dist', 'build', 'coverage', '__pycache__',
  '.pytest_cache', '.venv', 'venv', 'env', 'tests', 'test',
  '.next', '.nuxt', '.svelte-kit',
])

const SKIP_FILE_PATTERNS = [
  /^\.DS_Store$/,
  /^Thumbs\.db$/,
  /\.pyc$/,
  /\.sqlite$/,
  /\.db$/,
  /\.log$/,
  /\.tmp$/,
  /\.bak$/,
]

const MAX_FILE_SIZE = 1024 * 1024 // 1MB

// ─── Reference Extraction ────────────────────────────────────────────────────

export function extractReferencedPathsFromSkillMd(content: string): string[] {
  const paths = new Set<string>()

  // Markdown links: [text](path)
  const linkRegex = /\[([^\]]*)\]\(([^)]+)\)/g
  let match
  while ((match = linkRegex.exec(content)) !== null) {
    const p = match[2]
    if (isValidRelativePath(p)) paths.add(normalizePath(p))
  }

  // Markdown images: ![alt](path)
  const imgRegex = /!\[([^\]]*)\]\(([^)]+)\)/g
  while ((match = imgRegex.exec(content)) !== null) {
    const p = match[2]
    if (isValidRelativePath(p)) paths.add(normalizePath(p))
  }

  // Plain relative paths (word boundaries, common extensions)
  const plainRegex = /(?:^|[\s"'`(])(\.\/?(?:references|assets|images|media|docs)\/[^\s"'`)]+)/gm
  while ((match = plainRegex.exec(content)) !== null) {
    const p = match[1]
    if (isValidRelativePath(p)) paths.add(normalizePath(p))
  }

  // Bare relative paths to known dirs
  const bareRegex = /(?:^|[\s"'`(])((?:references|assets|images|media|docs)\/[^\s"'`)]*)/gm
  while ((match = bareRegex.exec(content)) !== null) {
    const p = match[1]
    if (isValidRelativePath(p)) paths.add(normalizePath(p))
  }

  return Array.from(paths)
}

function isValidRelativePath(p: string): boolean {
  if (!p) return false
  if (p.startsWith('http://') || p.startsWith('https://')) return false
  if (p.startsWith('/') || p.startsWith('\\')) return false
  if (p.includes('..')) return false
  if (p.startsWith('#')) return false
  return true
}

function normalizePath(p: string): string {
  return p.replace(/^\.\//, '').replace(/\\/g, '/')
}

// ─── Copy Logic ──────────────────────────────────────────────────────────────

export async function copySkillFiltered(
  srcDir: string,
  dstDir: string,
): Promise<CopySkillResult> {
  const copiedFiles: string[] = []
  const skippedFiles: { path: string; reason: string }[] = []
  let totalSize = 0

  await fs.mkdir(dstDir, { recursive: true })

  // Read SKILL.md to extract referenced paths
  let referencedPaths: string[] = []
  const skillMdPath = await findSkillMd(srcDir)
  if (skillMdPath) {
    try {
      const content = await fs.readFile(skillMdPath, 'utf-8')
      referencedPaths = extractReferencedPathsFromSkillMd(content)
    } catch { /* continue without references */ }
  }

  // Determine which reference-only dirs have full-dir references
  const referencedDirs = new Set<string>()
  const referencedFiles = new Set<string>()
  for (const ref of referencedPaths) {
    // If it ends with / or has no extension, treat as directory reference
    if (ref.endsWith('/')) {
      referencedDirs.add(ref.replace(/\/$/, ''))
    } else {
      referencedFiles.add(ref)
      // Also mark the parent directory as partially referenced
      const parts = ref.split('/')
      if (parts.length > 1) {
        referencedDirs.add(parts[0])
      }
    }
  }

  async function shouldCopy(rel: string, fullPath: string): Promise<'copy' | { skip: string }> {
    const parts = rel.split('/')
    const topDir = parts[0]
    const fileName = parts[parts.length - 1]

    // Check skip patterns
    for (const pattern of SKIP_FILE_PATTERNS) {
      if (pattern.test(fileName)) return { skip: 'matches skip pattern' }
    }

    // Root-level files
    if (parts.length === 1) {
      if (MUST_COPY_FILES.has(fileName)) return 'copy'
      if (ALLOWED_ROOT_FILES.has(fileName)) return 'copy'
      // Check size for other root files
      try {
        const st = await fs.stat(fullPath)
        if (st.size > MAX_FILE_SIZE) return { skip: `exceeds ${MAX_FILE_SIZE / 1024}KB` }
      } catch { return { skip: 'stat failed' } }
      // Allow small text/config files at root
      if (fileName.endsWith('.md') || fileName.endsWith('.txt') || fileName.endsWith('.json') || fileName.endsWith('.yaml') || fileName.endsWith('.yml') || fileName.endsWith('.toml')) {
        return 'copy'
      }
      return { skip: 'not in allowed root files list' }
    }

    // Directory-level checks
    if (SKIP_DIRS.has(topDir)) return { skip: `in skip directory: ${topDir}` }

    // Allowed directories - copy everything
    if (ALLOWED_DIRS.has(topDir)) {
      try {
        const st = await fs.stat(fullPath)
        if (st.size > MAX_FILE_SIZE) return { skip: `exceeds ${MAX_FILE_SIZE / 1024}KB` }
      } catch { return { skip: 'stat failed' } }
      return 'copy'
    }

    // Reference-only directories - only copy if referenced
    if (REFERENCE_ONLY_DIRS.has(topDir)) {
      // Full dir referenced
      if (referencedDirs.has(topDir)) {
        try {
          const st = await fs.stat(fullPath)
          if (st.size > MAX_FILE_SIZE) return { skip: `exceeds ${MAX_FILE_SIZE / 1024}KB` }
        } catch { return { skip: 'stat failed' } }
        return 'copy'
      }
      // Specific file referenced
      if (referencedFiles.has(rel)) return 'copy'
      return { skip: `not referenced in SKILL.md` }
    }

    // Other directories - be conservative, copy small files
    try {
      const st = await fs.stat(fullPath)
      if (st.size > MAX_FILE_SIZE) return { skip: `exceeds ${MAX_FILE_SIZE / 1024}KB` }
    } catch { return { skip: 'stat failed' } }
    return 'copy'
  }

  async function walkAndCopy(dir: string, prefix: string) {
    let entries: string[]
    try {
      entries = await fs.readdir(dir)
    } catch {
      return
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry)
      const rel = prefix ? `${prefix}/${entry}` : entry

      let st
      try {
        st = await fs.lstat(fullPath)
      } catch {
        continue
      }

      if (st.isSymbolicLink()) {
        skippedFiles.push({ path: rel, reason: 'symlink' })
        continue
      }

      if (st.isDirectory()) {
        if (SKIP_DIRS.has(entry)) {
          skippedFiles.push({ path: rel, reason: `skip directory` })
          continue
        }
        await walkAndCopy(fullPath, rel)
        continue
      }

      if (!st.isFile()) continue

      const decision = await shouldCopy(rel, fullPath)
      if (decision === 'copy') {
        const destPath = path.join(dstDir, rel)
        await fs.mkdir(path.dirname(destPath), { recursive: true })
        await fs.copyFile(fullPath, destPath)
        copiedFiles.push(rel)
        totalSize += st.size
      } else {
        skippedFiles.push({ path: rel, reason: decision.skip })
      }
    }
  }

  await walkAndCopy(srcDir, '')

  // Ensure SKILL.md exists (normalize skill.md -> SKILL.md)
  const dstSkillMd = path.join(dstDir, 'SKILL.md')
  const dstSkillMdLower = path.join(dstDir, 'skill.md')
  try {
    await fs.access(dstSkillMd)
  } catch {
    try {
      await fs.access(dstSkillMdLower)
      const content = await fs.readFile(dstSkillMdLower, 'utf-8')
      await fs.writeFile(dstSkillMd, content, 'utf-8')
      await fs.rm(dstSkillMdLower, { force: true })
    } catch { /* no skill.md either */ }
  }

  return { copiedFiles, skippedFiles, totalSize }
}

async function findSkillMd(dir: string): Promise<string | null> {
  const upper = path.join(dir, 'SKILL.md')
  try {
    await fs.access(upper)
    return upper
  } catch {}
  const lower = path.join(dir, 'skill.md')
  try {
    await fs.access(lower)
    return lower
  } catch {}
  return null
}
