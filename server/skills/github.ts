/**
 * GitHub-based Skill import: two-phase preview -> confirm flow.
 *
 * 1. `previewGithubSkills(input, ref?, subdir?)` downloads and analyzes
 *    the repo, returning detected skills without writing anything.
 *
 * 2. `importGithubSkills(preview, selected?, agent?, scope?)` copies skill
 *    directories into the target agent's skill folder.
 */
import fs from 'fs/promises'
import { createWriteStream } from 'fs'
import path from 'path'
import os from 'os'
import { pipeline } from 'stream/promises'
import { Readable } from 'stream'

// ─── Preview types ──────────────────────────────────────────────────────────

export interface PreviewSkill {
  name: string
  subdir: string
  description: string
  files: string[]
  hasSkillMd: boolean
  frontmatter: Record<string, unknown>
}

export interface SkillGithubPreview {
  owner: string
  repo: string
  ref: string
  commit: string
  skills: PreviewSkill[]
  warnings: string[]
}

export interface SkillGithubImportResult {
  imported: string[]
  paths: string[]
}

// ─── GitHub URL parsing ─────────────────────────────────────────────────────

function parseGithubInput(input: string): { owner: string; repo: string; ref?: string; subdir?: string } | null {
  let url: URL | null = null
  try { url = new URL(input) } catch {}

  if (url && url.hostname === 'github.com') {
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '').split('/')
    if (parts.length < 2) return null
    const owner = parts[0]
    const repo = parts[1]
    let ref: string | undefined
    let subdir: string | undefined
    if (parts[2] === 'tree' && parts.length >= 4) {
      ref = parts[3]
      if (parts.length > 4) subdir = parts.slice(4).join('/')
    }
    return { owner, repo, ref, subdir }
  }

  const simple = input.replace(/\.git$/, '').replace(/^github:/, '')
  const parts = simple.split('/')
  if (parts.length >= 2) {
    return { owner: parts[0], repo: parts[1], subdir: parts.length > 2 ? parts.slice(2).join('/') : undefined }
  }
  return null
}

async function resolveRef(owner: string, repo: string, ref?: string): Promise<{ ref: string; commit: string }> {
  const branch = ref || 'main'
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits/${branch}`, {
    headers: { Accept: 'application/vnd.github.v3+json', 'User-Agent': 'skill-hub' },
  })
  if (!res.ok) {
    if (!ref) {
      const res2 = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits/master`, {
        headers: { Accept: 'application/vnd.github.v3+json', 'User-Agent': 'skill-hub' },
      })
      if (res2.ok) {
        const data = await res2.json() as { sha: string }
        return { ref: 'master', commit: data.sha }
      }
    }
    throw new Error(`Cannot resolve ref for ${owner}/${repo}@${branch}: ${res.status}`)
  }
  const data = await res.json() as { sha: string }
  return { ref: branch, commit: data.sha }
}

async function downloadAndExtract(owner: string, repo: string, commit: string): Promise<string> {
  const tmpBase = process.platform === 'win32'
    ? path.join(process.env.SYSTEMDRIVE || 'C:', 'temp', 'skill-hub')
    : os.tmpdir()
  const tmpDir = path.join(tmpBase, `sk-${Date.now()}`)
  await fs.mkdir(tmpDir, { recursive: true })
  const { execSync } = await import('child_process')

  if (process.platform === 'win32') {
    const zipUrl = `https://github.com/${owner}/${repo}/archive/${commit}.zip`
    const res = await fetch(zipUrl, { headers: { 'User-Agent': 'skill-hub' } })
    if (!res.ok) throw new Error(`Failed to download: ${res.status}`)
    const zipPath = path.join(tmpDir, 'archive.zip')
    const body = res.body
    if (!body) throw new Error('Empty response body')
    await pipeline(Readable.fromWeb(body as any), createWriteStream(zipPath))
    execSync(
      `powershell -NoProfile -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${tmpDir}' -Force"`,
      { stdio: 'pipe', timeout: 120_000 },
    )
  } else {
    const tarUrl = `https://github.com/${owner}/${repo}/archive/${commit}.tar.gz`
    const res = await fetch(tarUrl, { headers: { 'User-Agent': 'skill-hub' } })
    if (!res.ok) throw new Error(`Failed to download: ${res.status}`)
    const tarPath = path.join(tmpDir, 'archive.tar.gz')
    const body = res.body
    if (!body) throw new Error('Empty response body')
    await pipeline(Readable.fromWeb(body as any), createWriteStream(tarPath))
    execSync(`tar -xzf "${tarPath}" -C "${tmpDir}"`, { stdio: 'pipe' })
  }

  const entries = await fs.readdir(tmpDir)
  const dirs = []
  for (const e of entries) {
    const st = await fs.stat(path.join(tmpDir, e))
    if (st.isDirectory()) dirs.push(e)
  }
  return dirs.length === 1 ? path.join(tmpDir, dirs[0]) : tmpDir
}

// ─── Skill detection ────────────────────────────────────────────────────────

const AGENT_SKILL_DIRS = [
  '.claude/skills', '.cursor/skills', '.windsurf/skills', '.copilot/skills',
  '.kiro/skills', '.trae/skills', '.continue/skills', '.factory/skills',
]

async function isSkillDir(dir: string): Promise<boolean> {
  try {
    await fs.access(path.join(dir, 'SKILL.md'))
    return true
  } catch {
    return false
  }
}

async function parseFrontmatter(filePath: string): Promise<{ frontmatter: Record<string, unknown>; description: string }> {
  try {
    const raw = await fs.readFile(filePath, 'utf-8')
    const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)
    const frontmatter: Record<string, unknown> = {}
    let description = ''

    if (match) {
      for (const line of match[1].split(/\r?\n/)) {
        const idx = line.indexOf(':')
        if (idx > 0) {
          const key = line.slice(0, idx).trim()
          const value = line.slice(idx + 1).trim()
          frontmatter[key] = value
        }
      }
      const afterFm = raw.slice(match[0].length).trim()
      const firstLine = afterFm.split(/\r?\n/)[0] || ''
      description = firstLine.replace(/^#+\s*/, '').trim()
    } else {
      const firstLine = raw.trim().split(/\r?\n/)[0] || ''
      description = firstLine.replace(/^#+\s*/, '').trim()
    }

    return {
      frontmatter,
      description: (frontmatter.description as string) || description || '',
    }
  } catch {
    return { frontmatter: {}, description: '' }
  }
}

async function listFilesRecursive(dir: string, prefix = ''): Promise<string[]> {
  const files: string[] = []
  let entries: string[]
  try { entries = await fs.readdir(dir) } catch { return files }
  for (const entry of entries) {
    const full = path.join(dir, entry)
    const rel = prefix ? `${prefix}/${entry}` : entry
    let st
    try { st = await fs.stat(full) } catch { continue }
    if (st.isDirectory()) {
      files.push(...await listFilesRecursive(full, rel))
    } else if (st.isFile()) {
      files.push(rel)
    }
  }
  return files
}

async function detectSkillsInRepo(root: string, requestedSubdir?: string): Promise<PreviewSkill[]> {
  const analysisRoot = requestedSubdir ? path.join(root, requestedSubdir) : root
  const skills: PreviewSkill[] = []
  const seen = new Set<string>()

  async function addSkill(dir: string, subdir: string) {
    if (seen.has(subdir)) return
    seen.add(subdir)
    const hasSkillMd = await isSkillDir(dir)
    const files = await listFilesRecursive(dir)
    if (!hasSkillMd && files.length === 0) return

    const name = path.basename(subdir) || path.basename(dir)
    let description = ''
    let frontmatter: Record<string, unknown> = {}

    if (hasSkillMd) {
      const parsed = await parseFrontmatter(path.join(dir, 'SKILL.md'))
      frontmatter = parsed.frontmatter
      description = parsed.description
    }

    skills.push({ name, subdir, description, files, hasSkillMd, frontmatter })
  }

  // If the root itself is a skill
  if (await isSkillDir(analysisRoot)) {
    await addSkill(analysisRoot, requestedSubdir || '')
    return skills
  }

  // Strategy 1: agent skill dirs (.claude/skills/, .cursor/skills/, etc.)
  for (const asd of AGENT_SKILL_DIRS) {
    const container = path.join(analysisRoot, asd)
    try {
      const st = await fs.stat(container)
      if (!st.isDirectory()) continue
    } catch { continue }

    const entries = await fs.readdir(container)
    for (const entry of entries) {
      if (entry.startsWith('.')) continue
      const full = path.join(container, entry)
      try {
        const st = await fs.stat(full)
        if (st.isDirectory()) await addSkill(full, `${asd}/${entry}`)
      } catch {}
    }

    if (skills.length === 0 && await isSkillDir(container)) {
      await addSkill(container, asd)
    }
  }

  // Strategy 2: top-level skills/ dir
  const skillsDir = path.join(analysisRoot, 'skills')
  try {
    const st = await fs.stat(skillsDir)
    if (st.isDirectory()) {
      const entries = await fs.readdir(skillsDir)
      for (const entry of entries) {
        if (entry.startsWith('.')) continue
        const full = path.join(skillsDir, entry)
        try {
          const st2 = await fs.stat(full)
          if (st2.isDirectory() && await isSkillDir(full)) {
            await addSkill(full, `skills/${entry}`)
          }
        } catch {}
      }
    }
  } catch {}

  // Strategy 3: top-level subdirs with SKILL.md
  try {
    const entries = await fs.readdir(analysisRoot)
    for (const entry of entries) {
      if (entry.startsWith('.')) continue
      const full = path.join(analysisRoot, entry)
      try {
        const st = await fs.stat(full)
        if (st.isDirectory() && await isSkillDir(full)) {
          await addSkill(full, entry)
        }
      } catch {}
    }
  } catch {}

  // Strategy 4: deep recursive search (up to 4 levels)
  if (skills.length === 0) {
    async function deepSearch(dir: string, rel: string, depth: number) {
      if (depth > 4) return
      let entries: string[]
      try { entries = await fs.readdir(dir) } catch { return }
      for (const entry of entries) {
        if (entry.startsWith('.') || entry === 'node_modules' || entry === '__pycache__') continue
        const full = path.join(dir, entry)
        const entryRel = rel ? `${rel}/${entry}` : entry
        try {
          const st = await fs.stat(full)
          if (st.isDirectory()) {
            if (await isSkillDir(full)) await addSkill(full, entryRel)
            else await deepSearch(full, entryRel, depth + 1)
          }
        } catch {}
      }
    }
    await deepSearch(analysisRoot, '', 0)
  }

  return skills
}

// ─── Preview ────────────────────────────────────────────────────────────────

export async function previewGithubSkills(
  input: string,
  refOverride?: string,
  subdirOverride?: string,
): Promise<SkillGithubPreview> {
  const parsed = parseGithubInput(input)
  if (!parsed) throw new Error('Invalid GitHub URL or owner/repo format')

  const { owner, repo } = parsed
  const requestedRef = refOverride || parsed.ref
  const requestedSubdir = subdirOverride || parsed.subdir

  const { ref: resolvedRef, commit } = await resolveRef(owner, repo, requestedRef)
  const root = await downloadAndExtract(owner, repo, commit)

  if (requestedSubdir) {
    try {
      await fs.stat(path.join(root, requestedSubdir))
    } catch {
      throw new Error(`Subdirectory '${requestedSubdir}' not found in ${owner}/${repo}`)
    }
  }

  const skills = await detectSkillsInRepo(root, requestedSubdir)
  const warnings: string[] = []

  if (skills.length === 0) {
    warnings.push('No skills detected. Looked for directories containing SKILL.md in: root, .claude/skills/, .cursor/skills/, skills/, and subdirectories.')
  }

  // Cleanup temp dir
  fs.rm(path.dirname(root) === os.tmpdir() ? root : path.dirname(root), { recursive: true, force: true }).catch(() => {})

  return { owner, repo, ref: resolvedRef, commit, skills, warnings }
}

// ─── Import (confirm) ───────────────────────────────────────────────────────

type ImportAgent = 'claude-code' | 'cursor' | 'windsurf' | 'universal'

function getSkillInstallDir(agent: ImportAgent, scope: 'global' | 'project', projectPath?: string): string {
  const home = os.homedir()
  if (scope === 'project' && projectPath) {
    switch (agent) {
      case 'claude-code': return path.join(projectPath, '.claude', 'skills')
      case 'cursor': return path.join(projectPath, '.cursor', 'skills')
      case 'windsurf': return path.join(projectPath, '.windsurf', 'skills')
      default: return path.join(projectPath, '.claude', 'skills')
    }
  }
  switch (agent) {
    case 'claude-code': return path.join(home, '.claude', 'skills')
    case 'cursor': return path.join(home, '.cursor', 'skills')
    case 'windsurf': return path.join(home, '.windsurf', 'skills')
    default: return path.join(home, '.claude', 'skills')
  }
}

export async function importGithubSkills(
  preview: SkillGithubPreview,
  selectedNames?: string[],
  agent: ImportAgent = 'claude-code',
  scope: 'global' | 'project' = 'global',
  projectPath?: string,
): Promise<SkillGithubImportResult> {
  const { owner, repo, commit } = preview
  const root = await downloadAndExtract(owner, repo, commit)

  const selected = selectedNames ? new Set(selectedNames) : null
  const imported: string[] = []
  const paths: string[] = []

  const installDir = getSkillInstallDir(agent, scope, projectPath)
  await fs.mkdir(installDir, { recursive: true })

  for (const skill of preview.skills) {
    if (selected && !selected.has(skill.name)) continue

    const srcDir = skill.subdir ? path.join(root, skill.subdir) : root
    const destDir = path.join(installDir, skill.name)

    try { await fs.rm(destDir, { recursive: true, force: true }) } catch {}
    await fs.mkdir(destDir, { recursive: true })

    // Copy all files
    for (const rel of skill.files) {
      const from = path.join(srcDir, rel)
      const to = path.join(destDir, rel)
      try {
        await fs.mkdir(path.dirname(to), { recursive: true })
        await fs.copyFile(from, to)
      } catch {}
    }

    // Ensure SKILL.md exists with source metadata
    const skillMdPath = path.join(destDir, 'SKILL.md')
    try { await fs.access(skillMdPath) } catch {
      const content = `---\nname: ${skill.name}\ndescription: "Imported from ${owner}/${repo}"\n---\n\n# ${skill.name}\n\nImported from https://github.com/${owner}/${repo}\n`
      await fs.writeFile(skillMdPath, content, 'utf-8')
    }

    imported.push(skill.name)
    paths.push(destDir)
  }

  // Cleanup temp dir
  fs.rm(path.dirname(root) === os.tmpdir() ? root : path.dirname(root), { recursive: true, force: true }).catch(() => {})

  return { imported, paths }
}
