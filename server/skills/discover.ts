/**
 * Discover unmanaged skills on the local system.
 */
import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import type { DiscoveredSkill, ServiceResult } from './types.js'
import { listManagedSkills } from './registry.js'
import { SKILL_TARGETS } from './targets.js'

interface DiscoverInput {
  extraDirs?: string[]
  projectDirs?: string[]
}

export async function discoverUnmanagedSkills(
  input: DiscoverInput = {},
): Promise<ServiceResult<DiscoveredSkill[]>> {
  try {
    const home = os.homedir()
    const managed = await listManagedSkills()

    // Build sets for quick lookup
    const managedPaths = new Set<string>()
    const deployedPaths = new Set<string>()
    for (const skill of managed) {
      managedPaths.add(normPath(skill.path))
      for (const agentDeps of Object.values(skill.deployments)) {
        for (const dep of agentDeps) {
          deployedPaths.add(normPath(dep.deployedPath))
        }
      }
    }

    const discovered: DiscoveredSkill[] = []
    const seen = new Set<string>()

    async function scanDir(dir: string, agent?: string, scope?: 'global' | 'project', projectPath?: string) {
      let entries: string[]
      try {
        entries = await fs.readdir(dir)
      } catch {
        return
      }

      for (const entry of entries) {
        if (entry.startsWith('.')) continue
        const entryPath = path.join(dir, entry)

        let st
        try { st = await fs.lstat(entryPath) } catch { continue }
        if (!st.isDirectory() && !st.isSymbolicLink()) continue

        let realPath: string
        try { realPath = await fs.realpath(entryPath) } catch { realPath = entryPath }

        // Dedup by realpath
        const normalized = normPath(realPath)
        if (seen.has(normalized)) continue
        seen.add(normalized)

        // Check if it has SKILL.md
        const hasSkillMd = await hasSkillMdFile(realPath)
        if (!hasSkillMd) continue

        const alreadyManaged = managedPaths.has(normalized) || deployedPaths.has(normPath(entryPath))

        discovered.push({
          name: entry,
          path: entryPath,
          realPath,
          agent,
          scope,
          projectPath,
          hasSkillMd,
          isSymlink: st.isSymbolicLink(),
          alreadyManaged,
        })
      }
    }

    // 1. Scan global agent skill directories
    for (const target of SKILL_TARGETS) {
      if (!target.supportsGlobal) continue
      const globalDir = path.join(home, target.skillsDir)
      await scanDir(globalDir, target.id, 'global')
    }

    // 2. Scan project directories
    const projectDirs = input.projectDirs || []
    for (const projDir of projectDirs) {
      for (const target of SKILL_TARGETS) {
        if (!target.supportsProject) continue
        const projectSkillsDir = path.join(projDir, target.skillsDir)
        await scanDir(projectSkillsDir, target.id, 'project', projDir)
      }
    }

    // 3. Extra directories
    for (const extra of input.extraDirs || []) {
      await scanDir(extra)
    }

    return { ok: true, data: discovered }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Discovery failed' }
  }
}

async function hasSkillMdFile(dir: string): Promise<boolean> {
  try { await fs.access(path.join(dir, 'SKILL.md')); return true } catch {}
  try { await fs.access(path.join(dir, 'skill.md')); return true } catch {}
  return false
}

function normPath(p: string): string {
  return path.resolve(p).toLowerCase()
}
