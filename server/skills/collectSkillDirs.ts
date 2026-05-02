/**
 * Discover skill directories within a repository or local path.
 */
import fs from 'fs/promises'
import path from 'path'
import type { SkillDir } from './types.js'

const AGENT_SKILL_DIRS = [
  '.claude/skills', '.cursor/skills', '.codex/skills', '.windsurf/skills',
  '.continue/skills', '.github/skills', '.kiro/skills', '.trae/skills',
  '.qoder/skills', '.agents/skills', '.roo/skills',
]

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'target', '__pycache__',
  '.venv', 'venv', 'coverage', '.next', '.nuxt', '.svelte-kit',
])

async function hasSkillMd(dir: string): Promise<boolean> {
  try {
    await fs.access(path.join(dir, 'SKILL.md'))
    return true
  } catch {}
  try {
    await fs.access(path.join(dir, 'skill.md'))
    return true
  } catch {}
  return false
}

async function isDir(p: string): Promise<boolean> {
  try {
    const st = await fs.stat(p)
    return st.isDirectory()
  } catch {
    return false
  }
}

export async function collectSkillDirs(
  repoRoot: string,
  preferredSubdir?: string,
): Promise<SkillDir[]> {
  const skills: SkillDir[] = []
  const seen = new Set<string>()

  function addSkill(absolutePath: string, relativePath: string, name: string) {
    // Dedup by realpath-normalized path
    const normalized = path.resolve(absolutePath)
    if (seen.has(normalized)) return
    seen.add(normalized)
    skills.push({ absolutePath, relativePath, name })
  }

  // 1. If preferredSubdir specified, only check that directory
  if (preferredSubdir) {
    const subdirPath = path.join(repoRoot, preferredSubdir)
    if (await isDir(subdirPath) && await hasSkillMd(subdirPath)) {
      const name = path.basename(preferredSubdir) || path.basename(subdirPath)
      addSkill(subdirPath, preferredSubdir, name)
    } else {
      // Maybe the subdir contains multiple skills
      if (await isDir(subdirPath)) {
        const entries = await safeReaddir(subdirPath)
        for (const entry of entries) {
          if (entry.startsWith('.')) continue
          const entryPath = path.join(subdirPath, entry)
          if (await isDir(entryPath) && await hasSkillMd(entryPath)) {
            addSkill(entryPath, `${preferredSubdir}/${entry}`, entry)
          }
        }
      }
    }
    return sortSkills(skills)
  }

  // 2. If repo root is a skill
  if (await hasSkillMd(repoRoot)) {
    const name = path.basename(repoRoot)
    addSkill(repoRoot, '', name)
    return sortSkills(skills)
  }

  // 3. Scan agent skill directories
  for (const asd of AGENT_SKILL_DIRS) {
    const container = path.join(repoRoot, asd)
    if (!await isDir(container)) continue

    const entries = await safeReaddir(container)
    for (const entry of entries) {
      if (entry.startsWith('.')) continue
      const entryPath = path.join(container, entry)
      if (await isDir(entryPath)) {
        if (await hasSkillMd(entryPath)) {
          addSkill(entryPath, `${asd}/${entry}`, entry)
        }
      }
    }

    // Container itself might be a skill
    if (skills.length === 0 && await hasSkillMd(container)) {
      addSkill(container, asd, path.basename(asd))
    }
  }

  // 4. Top-level skills/ directory
  const skillsDir = path.join(repoRoot, 'skills')
  if (await isDir(skillsDir)) {
    const entries = await safeReaddir(skillsDir)
    for (const entry of entries) {
      if (entry.startsWith('.')) continue
      const entryPath = path.join(skillsDir, entry)
      if (await isDir(entryPath) && await hasSkillMd(entryPath)) {
        addSkill(entryPath, `skills/${entry}`, entry)
      }
    }
  }

  // 5. Top-level subdirectories with SKILL.md
  {
    const entries = await safeReaddir(repoRoot)
    for (const entry of entries) {
      if (entry.startsWith('.') || SKIP_DIRS.has(entry)) continue
      const entryPath = path.join(repoRoot, entry)
      if (await isDir(entryPath) && await hasSkillMd(entryPath)) {
        addSkill(entryPath, entry, entry)
      }
    }
  }

  // 6. Deep recursive search if nothing found yet
  if (skills.length === 0) {
    await deepSearch(repoRoot, '', 0, 5, (abs, rel, name) => addSkill(abs, rel, name))
  }

  return sortSkills(skills)
}

async function deepSearch(
  dir: string,
  prefix: string,
  depth: number,
  maxDepth: number,
  addFn: (abs: string, rel: string, name: string) => void,
): Promise<void> {
  if (depth > maxDepth) return
  const entries = await safeReaddir(dir)
  for (const entry of entries) {
    if (entry.startsWith('.') || SKIP_DIRS.has(entry)) continue
    const entryPath = path.join(dir, entry)
    const rel = prefix ? `${prefix}/${entry}` : entry
    if (!await isDir(entryPath)) continue
    if (await hasSkillMd(entryPath)) {
      addFn(entryPath, rel, entry)
    } else {
      await deepSearch(entryPath, rel, depth + 1, maxDepth, addFn)
    }
  }
}

async function safeReaddir(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir)
  } catch {
    return []
  }
}

function sortSkills(skills: SkillDir[]): SkillDir[] {
  return skills.sort((a, b) => a.relativePath.localeCompare(b.relativePath))
}
