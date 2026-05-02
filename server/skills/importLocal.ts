/**
 * Import a local skill directory into the managed registry.
 */
import fs from 'fs/promises'
import path from 'path'
import type { ManagedSkill, SkillSource, ServiceResult } from './types.js'
import { generateSkillId } from './id.js'
import { hashSkillDir } from './hash.js'
import { copySkillFiltered } from './copySkillFiltered.js'
import { getManagedSkillPath, listManagedSkills, upsertManagedSkill } from './registry.js'

interface ImportLocalInput {
  path: string
  name?: string
  copyToManagedDir: boolean
}

export async function importLocalSkill(
  input: ImportLocalInput,
): Promise<ServiceResult<ManagedSkill>> {
  try {
    // 1. Validate path exists
    let st
    try {
      st = await fs.stat(input.path)
    } catch {
      return { ok: false, error: `Path does not exist: ${input.path}` }
    }
    if (!st.isDirectory()) {
      return { ok: false, error: `Path is not a directory: ${input.path}` }
    }

    // 2. Check for SKILL.md
    const hasSkillMd = await checkSkillMd(input.path)
    if (!hasSkillMd) {
      return { ok: false, error: `Directory does not contain SKILL.md or skill.md: ${input.path}` }
    }

    // 3. Check if already in registry
    const existing = await listManagedSkills()
    const normalized = path.resolve(input.path).toLowerCase()
    const alreadyRegistered = existing.find((s) => path.resolve(s.path).toLowerCase() === normalized)
    if (alreadyRegistered) {
      return { ok: false, error: `Already registered as "${alreadyRegistered.name}" (${alreadyRegistered.id})` }
    }

    // 4. Generate ID and source
    const skillName = input.name || path.basename(input.path)
    const source: SkillSource = { type: 'local', path: input.path }
    const skillId = generateSkillId(source, skillName)

    let skillPath: string

    // 5. Copy to managed dir or reference in-place
    if (input.copyToManagedDir) {
      skillPath = getManagedSkillPath(skillId)
      try {
        await fs.rm(skillPath, { recursive: true, force: true })
      } catch {}
      const result = await copySkillFiltered(input.path, skillPath)
      if (result.copiedFiles.length === 0) {
        await fs.rm(skillPath, { recursive: true, force: true }).catch(() => {})
        return { ok: false, error: 'No files copied after filtering' }
      }
    } else {
      skillPath = input.path
    }

    // 6. Read description
    let description = ''
    try {
      const mdPath = path.join(skillPath, 'SKILL.md')
      const md = await fs.readFile(mdPath, 'utf-8')
      const fmMatch = md.match(/^---\r?\n([\s\S]*?)\r?\n---/)
      if (fmMatch) {
        const descMatch = fmMatch[1].match(/description:\s*["']?(.+?)["']?\s*$/m)
        if (descMatch) description = descMatch[1]
      }
    } catch {}

    // 7. Compute hashes
    const fileHashes = await hashSkillDir(skillPath)

    // 8. Create entry
    const now = new Date().toISOString()
    const skill: ManagedSkill = {
      id: skillId,
      name: skillName,
      description: description || undefined,
      source,
      version: 'local',
      path: skillPath,
      installedAt: now,
      updatedAt: now,
      deployments: {},
      fileHashes,
    }

    await upsertManagedSkill(skill)
    return { ok: true, data: skill }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Import failed' }
  }
}

async function checkSkillMd(dir: string): Promise<boolean> {
  try { await fs.access(path.join(dir, 'SKILL.md')); return true } catch {}
  try { await fs.access(path.join(dir, 'skill.md')); return true } catch {}
  return false
}
