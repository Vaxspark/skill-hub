/**
 * Install skills from a GitHub repository.
 */
import fs from 'fs/promises'
import path from 'path'
import type { ManagedSkill, SkillSource, ServiceResult } from './types.js'
import { parseGithubSkillSource } from './githubSource.js'
import { downloadGithubRepoZip, cleanupDownload } from './githubDownload.js'
import { collectSkillDirs } from './collectSkillDirs.js'
import { copySkillFiltered } from './copySkillFiltered.js'
import { hashSkillDir } from './hash.js'
import { generateSkillId, disambiguateId } from './id.js'
import {
  getManagedSkillPath,
  getManagedSkillsDir,
  loadSkillRegistry,
  saveSkillRegistry,
  getManagedSkill,
} from './registry.js'

interface InstallGithubInput {
  source: string
  name?: string
  overwrite?: boolean
}

interface InstallGithubResult {
  installed: ManagedSkill[]
  skipped: { name: string; reason: string }[]
  warnings: string[]
}

export async function installSkillFromGithub(
  input: InstallGithubInput,
): Promise<ServiceResult<InstallGithubResult>> {
  let downloaded
  try {
    // 1. Parse source
    const parsed = parseGithubSkillSource(input.source)

    // 2. Download
    downloaded = await downloadGithubRepoZip(parsed.owner, parsed.repo, parsed.ref)

    // 3. Collect skill directories
    const skillDirs = await collectSkillDirs(downloaded.rootDir, parsed.subdir)

    if (skillDirs.length === 0) {
      await cleanupDownload(downloaded)
      return {
        ok: false,
        error: `No skills found in ${parsed.owner}/${parsed.repo}${parsed.subdir ? '/' + parsed.subdir : ''}. ` +
          'Looked for directories containing SKILL.md in: root, agent dirs, skills/, and subdirectories.',
      }
    }

    // 4. Install each skill
    const registry = await loadSkillRegistry()
    const installed: ManagedSkill[] = []
    const skipped: { name: string; reason: string }[] = []
    const warnings: string[] = []

    await fs.mkdir(getManagedSkillsDir(), { recursive: true })

    for (const skillDir of skillDirs) {
      const skillName = input.name && skillDirs.length === 1
        ? input.name
        : skillDir.name

      const source: SkillSource = {
        type: 'github',
        owner: parsed.owner,
        repo: parsed.repo,
        ref: downloaded.ref,
        subdir: skillDir.relativePath || undefined,
        commit: downloaded.commit,
        url: parsed.url,
      }

      let skillId = generateSkillId(source, skillName)

      // Check for existing skill with same ID
      const existing = registry.skills.find((s) => s.id === skillId)
      if (existing) {
        if (!input.overwrite) {
          skipped.push({ name: skillName, reason: `Already installed (id: ${skillId})` })
          continue
        }
        // Overwrite: remove old managed content
        try {
          await fs.rm(existing.path, { recursive: true, force: true })
        } catch { /* may not exist */ }
        registry.skills = registry.skills.filter((s) => s.id !== skillId)
      }

      // Also check for ID collisions with different sources
      if (registry.skills.some((s) => s.id === skillId)) {
        skillId = disambiguateId(skillId, `${parsed.owner}/${parsed.repo}/${skillDir.relativePath}/${Date.now()}`)
      }

      // 5. Copy filtered content to managed directory
      const managedDir = getManagedSkillPath(skillId)
      try {
        await fs.rm(managedDir, { recursive: true, force: true })
      } catch {}

      const copyResult = await copySkillFiltered(skillDir.absolutePath, managedDir)

      if (copyResult.copiedFiles.length === 0) {
        skipped.push({ name: skillName, reason: 'No files to copy after filtering' })
        await fs.rm(managedDir, { recursive: true, force: true }).catch(() => {})
        continue
      }

      // Ensure SKILL.md exists
      const skillMdPath = path.join(managedDir, 'SKILL.md')
      try {
        await fs.access(skillMdPath)
      } catch {
        const content = `---\nname: "${skillName}"\ndescription: "Installed from ${parsed.owner}/${parsed.repo}"\n---\n\n# ${skillName}\n\nInstalled from https://github.com/${parsed.owner}/${parsed.repo}\n`
        await fs.writeFile(skillMdPath, content, 'utf-8')
      }

      // Read description from SKILL.md
      let description = ''
      try {
        const md = await fs.readFile(skillMdPath, 'utf-8')
        const fmMatch = md.match(/^---\r?\n([\s\S]*?)\r?\n---/)
        if (fmMatch) {
          const descMatch = fmMatch[1].match(/description:\s*["']?(.+?)["']?\s*$/m)
          if (descMatch) description = descMatch[1]
        }
        if (!description) {
          const afterFm = md.replace(/^---[\s\S]*?---\s*/, '')
          const firstLine = afterFm.trim().split(/\r?\n/)[0] || ''
          description = firstLine.replace(/^#+\s*/, '').trim()
        }
      } catch {}

      // 6. Compute file hashes
      const fileHashes = await hashSkillDir(managedDir)

      // 7. Create ManagedSkill entry
      const now = new Date().toISOString()
      const skill: ManagedSkill = {
        id: skillId,
        name: skillName,
        description: description || undefined,
        source,
        version: downloaded.commit || downloaded.ref || 'latest',
        path: managedDir,
        installedAt: now,
        updatedAt: now,
        deployments: {},
        fileHashes,
      }

      registry.skills.push(skill)
      installed.push(skill)

      if (copyResult.skippedFiles.length > 0) {
        warnings.push(`${skillName}: ${copyResult.skippedFiles.length} files skipped during copy`)
      }
    }

    // 8. Save registry
    await saveSkillRegistry(registry)

    // 9. Cleanup
    await cleanupDownload(downloaded)

    return { ok: true, data: { installed, skipped, warnings } }
  } catch (err: any) {
    if (downloaded) await cleanupDownload(downloaded).catch(() => {})
    return { ok: false, error: err?.message || 'Failed to install from GitHub' }
  }
}
