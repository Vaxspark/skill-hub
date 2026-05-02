/**
 * Update a GitHub-sourced skill with smart merge.
 */
import fs from 'fs/promises'
import path from 'path'
import type { ManagedSkill, SmartMergeResult, ServiceResult } from './types.js'
import { getManagedSkill, upsertManagedSkill } from './registry.js'
import { downloadGithubRepoZip, cleanupDownload } from './githubDownload.js'
import { collectSkillDirs } from './collectSkillDirs.js'
import { copySkillFiltered } from './copySkillFiltered.js'
import { hashFile, hashSkillDir } from './hash.js'
import { deploySkill } from './deploy.js'

// ─── Smart Merge ─────────────────────────────────────────────────────────────

interface SmartMergeInput {
  oldDir: string
  newDir: string
  originalHashes: Record<string, string>
}

export async function smartMergeSkillUpdate(input: SmartMergeInput): Promise<SmartMergeResult> {
  const { oldDir, newDir, originalHashes } = input
  const result: SmartMergeResult = {
    added: [], updated: [], removed: [], skippedModified: [], unchanged: [],
  }

  // Get all files in new version
  const newFiles = await listFilesRecursive(newDir)
  const newFileSet = new Set(newFiles)

  // Process new files
  for (const rel of newFiles) {
    const oldPath = path.join(oldDir, rel)
    const newPath = path.join(newDir, rel)

    const oldExists = await fileExists(oldPath)

    if (!oldExists) {
      // New file - add it
      const destPath = path.join(oldDir, rel)
      await fs.mkdir(path.dirname(destPath), { recursive: true })
      await fs.copyFile(newPath, destPath)
      result.added.push(rel)
      continue
    }

    // File exists in old - check if user modified it
    const currentHash = await hashFile(oldPath)
    const originalHash = originalHashes[rel]

    if (originalHash && currentHash !== originalHash) {
      // User modified this file - skip
      result.skippedModified.push(rel)
      continue
    }

    // Check if new version is different from current
    const newHash = await hashFile(newPath)
    if (newHash === currentHash) {
      result.unchanged.push(rel)
      continue
    }

    // Safe to overwrite
    await fs.copyFile(newPath, oldPath)
    result.updated.push(rel)
  }

  // Check for files that should be removed
  for (const rel of Object.keys(originalHashes)) {
    if (newFileSet.has(rel)) continue // Still exists in new version

    const oldPath = path.join(oldDir, rel)
    if (!await fileExists(oldPath)) continue // Already gone

    const currentHash = await hashFile(oldPath)
    if (currentHash !== originalHashes[rel]) {
      // User modified - keep it
      result.skippedModified.push(rel)
      continue
    }

    // Safe to remove
    await fs.rm(oldPath, { force: true })
    result.removed.push(rel)
  }

  return result
}

// ─── Update Skill ────────────────────────────────────────────────────────────

interface UpdateResult {
  merge: SmartMergeResult
  newVersion: string
  autoRedeployed: string[]
}

export async function updateSkill(
  skillId: string,
  autoRedeploy = false,
): Promise<ServiceResult<UpdateResult>> {
  let downloaded

  try {
    const skill = await getManagedSkill(skillId)
    if (!skill) return { ok: false, error: `Skill not found: ${skillId}` }

    if (skill.source.type !== 'github') {
      return { ok: false, error: 'Only GitHub-sourced skills can be updated' }
    }

    const src = skill.source as { owner: string; repo: string; ref?: string; subdir?: string }

    // Download latest
    downloaded = await downloadGithubRepoZip(src.owner, src.repo, src.ref)

    // Find the skill directory in the downloaded repo
    const skillDirs = await collectSkillDirs(downloaded.rootDir, src.subdir)
    if (skillDirs.length === 0) {
      await cleanupDownload(downloaded)
      return { ok: false, error: 'Skill directory not found in updated source' }
    }

    // Use first match (or the one matching subdir)
    const sourceDir = skillDirs[0].absolutePath

    // Copy filtered to temp location
    const tempDir = skill.path + '.update-tmp'
    try { await fs.rm(tempDir, { recursive: true, force: true }) } catch {}
    await copySkillFiltered(sourceDir, tempDir)

    // Smart merge
    const mergeResult = await smartMergeSkillUpdate({
      oldDir: skill.path,
      newDir: tempDir,
      originalHashes: skill.fileHashes,
    })

    // Cleanup temp
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {})

    // Update registry
    const newHashes = await hashSkillDir(skill.path)
    const newVersion = downloaded.commit || downloaded.ref || new Date().toISOString()

    skill.fileHashes = newHashes
    skill.version = newVersion
    skill.updatedAt = new Date().toISOString()
    if (skill.source.type === 'github') {
      ;(skill.source as any).commit = downloaded.commit
    }
    await upsertManagedSkill(skill)

    // Auto-redeploy copy-mode deployments
    const autoRedeployed: string[] = []
    if (autoRedeploy) {
      for (const [agent, deps] of Object.entries(skill.deployments)) {
        for (const dep of deps) {
          if (dep.mode === 'copy') {
            const result = await deploySkill({
              skillId: skill.id,
              agent,
              scope: dep.scope,
              projectPath: dep.projectPath,
              mode: 'copy',
              overwrite: true,
            })
            if (result.ok) autoRedeployed.push(`${agent}/${dep.scope}`)
          }
        }
      }
    }

    await cleanupDownload(downloaded)
    return { ok: true, data: { merge: mergeResult, newVersion, autoRedeployed } }
  } catch (err: any) {
    if (downloaded) await cleanupDownload(downloaded).catch(() => {})
    return { ok: false, error: err?.message || 'Update failed' }
  }
}

// ─── Sync GitHub Group ───────────────────────────────────────────────────────

interface SyncGroupResult {
  updated: { id: string; name: string; merge: SmartMergeResult }[]
  newSkills: { name: string; relativePath: string }[]
  missing: { id: string; name: string }[]
}

export async function syncGithubSkillGroup(
  owner: string,
  repo: string,
  ref?: string,
  autoInstallNew = false,
): Promise<ServiceResult<SyncGroupResult>> {
  let downloaded

  try {
    downloaded = await downloadGithubRepoZip(owner, repo, ref)

    const { listManagedSkills } = await import('./registry.js')
    const allSkills = await listManagedSkills()

    // Find skills from this repo
    const repoSkills = allSkills.filter((s) => {
      if (s.source.type !== 'github') return false
      const src = s.source as { owner: string; repo: string }
      return src.owner === owner && src.repo === repo
    })

    // Collect skill dirs in the repo
    const repoDirs = await collectSkillDirs(downloaded.rootDir)

    const updated: SyncGroupResult['updated'] = []
    const newSkills: SyncGroupResult['newSkills'] = []
    const missing: SyncGroupResult['missing'] = []

    // Update existing skills
    for (const skill of repoSkills) {
      const src = skill.source as { subdir?: string }
      const matchDir = repoDirs.find((d) => d.relativePath === (src.subdir || ''))
      if (!matchDir) {
        missing.push({ id: skill.id, name: skill.name })
        continue
      }

      // Copy filtered to temp
      const tempDir = skill.path + '.sync-tmp'
      try { await fs.rm(tempDir, { recursive: true, force: true }) } catch {}
      await copySkillFiltered(matchDir.absolutePath, tempDir)

      const mergeResult = await smartMergeSkillUpdate({
        oldDir: skill.path,
        newDir: tempDir,
        originalHashes: skill.fileHashes,
      })

      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {})

      // Update registry
      const newHashes = await hashSkillDir(skill.path)
      skill.fileHashes = newHashes
      skill.version = downloaded.commit || downloaded.ref || new Date().toISOString()
      skill.updatedAt = new Date().toISOString()
      if (skill.source.type === 'github') {
        ;(skill.source as any).commit = downloaded.commit
      }
      await upsertManagedSkill(skill)

      updated.push({ id: skill.id, name: skill.name, merge: mergeResult })
    }

    // Find new skills in repo
    const installedSubdirs = new Set(repoSkills.map((s) => (s.source as any).subdir || ''))
    for (const dir of repoDirs) {
      if (!installedSubdirs.has(dir.relativePath)) {
        newSkills.push({ name: dir.name, relativePath: dir.relativePath })
      }
    }

    // Auto-install new skills if requested
    if (autoInstallNew && newSkills.length > 0) {
      const { installSkillFromGithub } = await import('./installGithub.js')
      for (const ns of newSkills) {
        await installSkillFromGithub({
          source: `${owner}/${repo}//${ns.relativePath}`,
          name: ns.name,
        })
      }
    }

    await cleanupDownload(downloaded)
    return { ok: true, data: { updated, newSkills, missing } }
  } catch (err: any) {
    if (downloaded) await cleanupDownload(downloaded).catch(() => {})
    return { ok: false, error: err?.message || 'Sync failed' }
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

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

async function fileExists(p: string): Promise<boolean> {
  try { await fs.access(p); return true } catch { return false }
}
