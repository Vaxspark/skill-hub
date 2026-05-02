/**
 * Skill conflict detection.
 */
import fs from 'fs/promises'
import path from 'path'
import type { ManagedSkill, SkillConflictGroup, DiscoveredSkill } from './types.js'
import { listManagedSkills } from './registry.js'

export async function detectSkillConflicts(
  unmanagedSkills?: DiscoveredSkill[],
): Promise<SkillConflictGroup[]> {
  const managed = await listManagedSkills()
  const conflicts: SkillConflictGroup[] = []

  // 1. Same name, different path
  const byName = new Map<string, ManagedSkill[]>()
  for (const skill of managed) {
    const key = skill.name.toLowerCase()
    if (!byName.has(key)) byName.set(key, [])
    byName.get(key)!.push(skill)
  }
  for (const [name, group] of byName) {
    if (group.length > 1) {
      const paths = new Set(group.map((s) => path.resolve(s.path)))
      if (paths.size > 1) {
        conflicts.push({
          code: 'same-name-different-path',
          severity: 'warning',
          message: `Multiple skills named "${group[0].name}" with different paths`,
          skills: group.map((s) => s.id),
          paths: group.map((s) => s.path),
        })
      }
    }
  }

  // 2. Same deployment path
  const byDeployedPath = new Map<string, string[]>()
  for (const skill of managed) {
    for (const deps of Object.values(skill.deployments)) {
      for (const dep of deps) {
        const normalized = path.resolve(dep.deployedPath).toLowerCase()
        if (!byDeployedPath.has(normalized)) byDeployedPath.set(normalized, [])
        byDeployedPath.get(normalized)!.push(skill.id)
      }
    }
  }
  for (const [deployedPath, skillIds] of byDeployedPath) {
    if (skillIds.length > 1) {
      const unique = [...new Set(skillIds)]
      if (unique.length > 1) {
        conflicts.push({
          code: 'same-deployment-path',
          severity: 'error',
          message: `Multiple skills deployed to same path`,
          skills: unique,
          paths: [deployedPath],
        })
      }
    }
  }

  // 3. Stale deployments
  for (const skill of managed) {
    for (const [agent, deps] of Object.entries(skill.deployments)) {
      for (const dep of deps) {
        try {
          await fs.access(dep.deployedPath)
        } catch {
          conflicts.push({
            code: 'stale-deployment',
            severity: 'warning',
            message: `Skill "${skill.name}" deployment to ${agent}/${dep.scope} is stale (path missing)`,
            skills: [skill.id],
            paths: [dep.deployedPath],
          })
        }
      }
    }
  }

  // 4. Unmanaged duplicates (if discovered skills provided)
  if (unmanagedSkills) {
    const managedNames = new Set(managed.map((s) => s.name.toLowerCase()))
    for (const discovered of unmanagedSkills) {
      if (discovered.alreadyManaged) continue
      if (managedNames.has(discovered.name.toLowerCase())) {
        conflicts.push({
          code: 'unmanaged-duplicate',
          severity: 'warning',
          message: `Unmanaged skill "${discovered.name}" has same name as a managed skill`,
          skills: [],
          paths: [discovered.path],
        })
      }
    }
  }

  return conflicts
}
