/**
 * Skill Hub Snapshot - Backup & Restore
 *
 * Creates point-in-time snapshots of the entire skill hub state:
 *   - skills/index.json (registry)
 *   - projects.json
 *   - All managed skill content directories
 *
 * Stored at: ~/.local/share/skill-hub/snapshots/<timestamp>/
 */
import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import crypto from 'crypto'
import type { ManagedSkill, SkillRegistryFile } from './types.js'
import { loadSkillRegistry, getRegistryPath, getManagedSkillsDir } from './registry.js'

// ─── Paths ───────────────────────────────────────────────────────────────────

function getSnapshotsDir(): string {
  const home = os.homedir()
  if (process.platform === 'win32') {
    return path.join(home, '.config', 'skill-hub', 'snapshots')
  }
  return path.join(home, '.local', 'share', 'skill-hub', 'snapshots')
}

function getProjectsPath(): string {
  return path.join(os.homedir(), '.config', 'skill-hub', 'projects.json')
}

// ─── Snapshot Manifest ───────────────────────────────────────────────────────

export interface SnapshotManifest {
  id: string
  createdAt: string
  skillCount: number
  totalFileCount: number
  totalSizeBytes: number
  description?: string
}

export interface SnapshotInfo extends SnapshotManifest {
  path: string
}

// ─── Copy directory recursively ──────────────────────────────────────────────

async function copyDirRecursive(src: string, dst: string): Promise<{ files: number; bytes: number }> {
  let files = 0
  let bytes = 0
  await fs.mkdir(dst, { recursive: true })

  const entries = await fs.readdir(src, { withFileTypes: true })
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name)
    const dstPath = path.join(dst, entry.name)
    if (entry.isDirectory()) {
      const sub = await copyDirRecursive(srcPath, dstPath)
      files += sub.files
      bytes += sub.bytes
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, dstPath)
      const stat = await fs.stat(dstPath)
      files++
      bytes += stat.size
    }
  }
  return { files, bytes }
}

// ─── Create Snapshot ─────────────────────────────────────────────────────────

export async function createSnapshot(description?: string): Promise<SnapshotInfo> {
  const id = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
  const snapshotDir = path.join(getSnapshotsDir(), id)
  await fs.mkdir(snapshotDir, { recursive: true })

  let totalFiles = 0
  let totalBytes = 0

  // 1. Copy skills registry
  try {
    const regPath = getRegistryPath()
    await fs.copyFile(regPath, path.join(snapshotDir, 'skills_index.json'))
    const stat = await fs.stat(path.join(snapshotDir, 'skills_index.json'))
    totalFiles++
    totalBytes += stat.size
  } catch {
    // Registry may not exist yet
    await fs.writeFile(path.join(snapshotDir, 'skills_index.json'), JSON.stringify({ version: 1, skills: [] }, null, 2))
  }

  // 2. Copy projects.json
  try {
    await fs.copyFile(getProjectsPath(), path.join(snapshotDir, 'projects.json'))
    const stat = await fs.stat(path.join(snapshotDir, 'projects.json'))
    totalFiles++
    totalBytes += stat.size
  } catch {
    await fs.writeFile(path.join(snapshotDir, 'projects.json'), JSON.stringify([]))
  }

  // 3. Copy managed skill contents
  const registry = await loadSkillRegistry()
  const contentsDir = path.join(snapshotDir, 'skill_contents')
  await fs.mkdir(contentsDir, { recursive: true })

  const managedDir = getManagedSkillsDir()
  for (const skill of registry.skills) {
    if (!skill.path.startsWith(managedDir)) continue
    try {
      await fs.access(skill.path)
      const skillBackup = path.join(contentsDir, skill.id)
      const { files, bytes } = await copyDirRecursive(skill.path, skillBackup)
      totalFiles += files
      totalBytes += bytes
    } catch {
      // Skill dir may not exist
    }
  }

  // 4. Write manifest
  const manifest: SnapshotManifest = {
    id,
    createdAt: new Date().toISOString(),
    skillCount: registry.skills.length,
    totalFileCount: totalFiles,
    totalSizeBytes: totalBytes,
    description,
  }
  await fs.writeFile(path.join(snapshotDir, 'manifest.json'), JSON.stringify(manifest, null, 2))

  return { ...manifest, path: snapshotDir }
}

// ─── List Snapshots ──────────────────────────────────────────────────────────

export async function listSnapshots(): Promise<SnapshotInfo[]> {
  const dir = getSnapshotsDir()
  try {
    await fs.access(dir)
  } catch {
    return []
  }

  const entries = await fs.readdir(dir, { withFileTypes: true })
  const snapshots: SnapshotInfo[] = []

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const manifestPath = path.join(dir, entry.name, 'manifest.json')
    try {
      const raw = await fs.readFile(manifestPath, 'utf-8')
      const manifest: SnapshotManifest = JSON.parse(raw)
      snapshots.push({ ...manifest, path: path.join(dir, entry.name) })
    } catch {
      continue
    }
  }

  return snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

// ─── Restore Snapshot ────────────────────────────────────────────────────────

export interface RestoreResult {
  ok: boolean
  restoredSkills: number
  warnings: string[]
}

export async function restoreSnapshot(snapshotId: string, options?: { restoreDeployments?: boolean }): Promise<RestoreResult> {
  const snapshotDir = path.join(getSnapshotsDir(), snapshotId)
  const manifestPath = path.join(snapshotDir, 'manifest.json')
  const warnings: string[] = []

  try {
    await fs.access(manifestPath)
  } catch {
    return { ok: false, restoredSkills: 0, warnings: ['Snapshot not found'] }
  }

  // 1. Read the snapshot registry
  const regRaw = await fs.readFile(path.join(snapshotDir, 'skills_index.json'), 'utf-8')
  const snapshotRegistry: SkillRegistryFile = JSON.parse(regRaw)

  // 2. Restore skill contents
  const managedDir = getManagedSkillsDir()
  const contentsDir = path.join(snapshotDir, 'skill_contents')
  let restoredCount = 0

  for (const skill of snapshotRegistry.skills) {
    const backupDir = path.join(contentsDir, skill.id)
    try {
      await fs.access(backupDir)
    } catch {
      warnings.push(`Skill content missing in snapshot: ${skill.name}`)
      continue
    }

    // Re-anchor path to current machine's managed dir
    const newPath = path.join(managedDir, skill.id)
    skill.path = newPath

    // Don't overwrite if target already exists
    try {
      await fs.access(newPath)
      warnings.push(`Skill already exists, skipping: ${skill.name}`)
      continue
    } catch {
      // Good, doesn't exist
    }

    await copyDirRecursive(backupDir, newPath)

    // Disable deployments unless explicitly requested
    if (!options?.restoreDeployments) {
      for (const agent of Object.keys(skill.deployments)) {
        for (const dep of skill.deployments[agent]) {
          dep.enabled = false
        }
      }
    }

    restoredCount++
  }

  // 3. Merge into current registry (don't overwrite existing skills)
  const { saveSkillRegistry } = await import('./registry.js')
  const currentRegistry = await loadSkillRegistry()
  const existingIds = new Set(currentRegistry.skills.map((s) => s.id))

  for (const skill of snapshotRegistry.skills) {
    if (existingIds.has(skill.id)) continue
    const restored = path.join(managedDir, skill.id)
    try {
      await fs.access(restored)
      currentRegistry.skills.push(skill)
    } catch {
      // Content wasn't restored, skip
    }
  }

  await saveSkillRegistry(currentRegistry)

  // 4. Optionally restore projects
  try {
    const projPath = path.join(snapshotDir, 'projects.json')
    await fs.access(projPath)
    // Only restore if no projects exist currently
    try {
      await fs.access(getProjectsPath())
    } catch {
      await fs.copyFile(projPath, getProjectsPath())
    }
  } catch {
    // No projects in snapshot
  }

  return { ok: true, restoredSkills: restoredCount, warnings }
}

// ─── Delete Snapshot ─────────────────────────────────────────────────────────

export async function deleteSnapshot(snapshotId: string): Promise<boolean> {
  const snapshotDir = path.join(getSnapshotsDir(), snapshotId)
  try {
    await fs.access(snapshotDir)
    await fs.rm(snapshotDir, { recursive: true, force: true })
    return true
  } catch {
    return false
  }
}
