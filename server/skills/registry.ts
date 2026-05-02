/**
 * Skill Registry
 *
 * Central index at ~/.config/skill-hub/skills/index.json
 * All skill add/edit/remove MUST go through this module.
 */
import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import type { ManagedSkill, SkillRegistryFile } from './types.js'

// ─── Paths ───────────────────────────────────────────────────────────────────

export function getRegistryDir(): string {
  return path.join(os.homedir(), '.config', 'skill-hub', 'skills')
}

export function getRegistryPath(): string {
  return path.join(getRegistryDir(), 'index.json')
}

export function getManagedSkillsDir(): string {
  const base = process.platform === 'win32'
    ? path.join(os.homedir(), '.local', 'share', 'skill-hub', 'skills')
    : path.join(os.homedir(), '.local', 'share', 'skill-hub', 'skills')
  return base
}

export function getManagedSkillPath(skillId: string): string {
  return path.join(getManagedSkillsDir(), skillId)
}

export function getTrashDir(): string {
  return path.join(os.homedir(), '.config', 'skill-hub', 'trash', 'skills')
}

export function getSnapshotsDir(): string {
  return path.join(os.homedir(), '.local', 'share', 'skill-hub', 'snapshots')
}

// ─── Atomic I/O ──────────────────────────────────────────────────────────────

function stripBom(raw: string): string {
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

async function atomicWriteJson(filePath: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const data = JSON.stringify(value, null, 2) + '\n'
  const tmp = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  )
  await fs.writeFile(tmp, data, 'utf-8')
  try {
    await fs.rename(tmp, filePath)
  } catch (err: any) {
    // On Windows, rename can fail if target is locked; fallback to write
    if (err?.code === 'EPERM' || err?.code === 'EACCES') {
      await fs.writeFile(filePath, data, 'utf-8')
      await fs.rm(tmp, { force: true }).catch(() => {})
    } else {
      await fs.rm(tmp, { force: true }).catch(() => {})
      throw err
    }
  }
}

// ─── Registry CRUD ───────────────────────────────────────────────────────────

export async function loadSkillRegistry(): Promise<SkillRegistryFile> {
  const filePath = getRegistryPath()
  try {
    const raw = stripBom(await fs.readFile(filePath, 'utf-8')).trim()
    if (!raw) return { version: 1, skills: [] }
    const parsed = JSON.parse(raw)
    // Compat: handle old format
    if (Array.isArray(parsed)) {
      return { version: 1, skills: parsed }
    }
    if (parsed && typeof parsed === 'object') {
      const skills = Array.isArray(parsed.skills) ? parsed.skills : []
      return { version: 1, skills: skills.map(ensureDefaults) }
    }
    return { version: 1, skills: [] }
  } catch (err: any) {
    if (err?.code === 'ENOENT') return { version: 1, skills: [] }
    // Corrupted file - return empty rather than crash
    return { version: 1, skills: [] }
  }
}

export async function saveSkillRegistry(registry: SkillRegistryFile): Promise<void> {
  await atomicWriteJson(getRegistryPath(), {
    version: 1,
    skills: registry.skills,
  })
}

export async function listManagedSkills(): Promise<ManagedSkill[]> {
  return (await loadSkillRegistry()).skills
}

export async function getManagedSkill(id: string): Promise<ManagedSkill | undefined> {
  const registry = await loadSkillRegistry()
  return registry.skills.find((s) => s.id === id)
}

export async function upsertManagedSkill(skill: ManagedSkill): Promise<ManagedSkill> {
  const registry = await loadSkillRegistry()
  const idx = registry.skills.findIndex((s) => s.id === skill.id)
  if (idx >= 0) {
    registry.skills[idx] = skill
  } else {
    registry.skills.push(skill)
  }
  await saveSkillRegistry(registry)
  return skill
}

export async function removeManagedSkill(id: string): Promise<ManagedSkill | undefined> {
  const registry = await loadSkillRegistry()
  const idx = registry.skills.findIndex((s) => s.id === id)
  if (idx < 0) return undefined
  const [removed] = registry.skills.splice(idx, 1)
  await saveSkillRegistry(registry)
  return removed
}

export async function findSkillBySource(
  type: string,
  owner?: string,
  repo?: string,
  subdir?: string,
): Promise<ManagedSkill | undefined> {
  const skills = await listManagedSkills()
  return skills.find((s) => {
    if (s.source.type !== type) return false
    if (type === 'github') {
      const src = s.source as { owner: string; repo: string; subdir?: string }
      return src.owner === owner && src.repo === repo && (src.subdir || '') === (subdir || '')
    }
    return false
  })
}

// ─── Defaults for compat ─────────────────────────────────────────────────────

function ensureDefaults(skill: Partial<ManagedSkill>): ManagedSkill {
  const now = new Date().toISOString()
  return {
    id: skill.id || 'unknown',
    name: skill.name || 'Unknown',
    source: skill.source || { type: 'manual' },
    version: skill.version || 'unknown',
    path: skill.path || '',
    installedAt: skill.installedAt || now,
    updatedAt: skill.updatedAt || now,
    deployments: skill.deployments || {},
    fileHashes: skill.fileHashes || {},
    description: skill.description,
    tags: skill.tags,
    category: skill.category,
    disabled: skill.disabled,
    health: skill.health,
    metadata: skill.metadata,
  }
}
