/**
 * Skill health check - evaluates the condition of managed skills.
 */
import fs from 'fs/promises'
import path from 'path'
import type { ManagedSkill, SkillHealth, SkillHealthIssue } from './types.js'
import { extractReferencedPathsFromSkillMd } from './copySkillFiltered.js'

export async function checkSkillHealth(skill: ManagedSkill): Promise<SkillHealth> {
  const issues: SkillHealthIssue[] = []
  let score = 100

  // 1. Path exists
  try {
    await fs.access(skill.path)
  } catch {
    issues.push({ severity: 'error', code: 'PATH_MISSING', message: `Skill path does not exist: ${skill.path}`, suggestion: 'Re-install or restore from trash' })
    score -= 50
    return finalize(score, issues)
  }

  // 2. SKILL.md exists
  const skillMdPath = path.join(skill.path, 'SKILL.md')
  let skillMdContent = ''
  try {
    skillMdContent = await fs.readFile(skillMdPath, 'utf-8')
  } catch {
    issues.push({ severity: 'error', code: 'SKILL_MD_MISSING', message: 'SKILL.md not found', suggestion: 'Create a SKILL.md file in the skill directory' })
    score -= 40
    return finalize(score, issues)
  }

  // 3. SKILL.md not empty
  if (skillMdContent.trim().length === 0) {
    issues.push({ severity: 'error', code: 'SKILL_MD_EMPTY', message: 'SKILL.md is empty', suggestion: 'Add content to SKILL.md' })
    score -= 30
  }

  // 4. Frontmatter parseable
  const fmMatch = skillMdContent.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (fmMatch) {
    // 5. Description present
    const hasDesc = /description:/i.test(fmMatch[1])
    if (!hasDesc) {
      issues.push({ severity: 'warning', code: 'NO_DESCRIPTION', message: 'No description in frontmatter', suggestion: 'Add description: field to frontmatter' })
      score -= 10
    }

    // Check name consistency
    const nameMatch = fmMatch[1].match(/name:\s*["']?(.+?)["']?\s*$/m)
    if (nameMatch && nameMatch[1] !== skill.name) {
      issues.push({ severity: 'info', code: 'NAME_MISMATCH', message: `SKILL.md name "${nameMatch[1]}" differs from registry name "${skill.name}"` })
      score -= 3
    }
  } else if (skillMdContent.trim().length > 0) {
    // No frontmatter but has content - just info
    issues.push({ severity: 'info', code: 'NO_FRONTMATTER', message: 'No YAML frontmatter found', suggestion: 'Add ---\\nname: ...\\n--- header' })
    score -= 5
  }

  // 6. Referenced files exist
  const refs = extractReferencedPathsFromSkillMd(skillMdContent)
  for (const ref of refs.slice(0, 20)) { // Cap to avoid too many checks
    const refPath = path.join(skill.path, ref)
    try {
      await fs.access(refPath)
    } catch {
      issues.push({ severity: 'warning', code: 'REFERENCE_MISSING', message: `Referenced file not found: ${ref}` })
      score -= 5
    }
  }

  // 7. Check for absolute path references
  const absPathMatch = skillMdContent.match(/(?:^|[\s"'`(])(\/[^\s"'`)\n]{5,}|[A-Z]:\\[^\s"'`)\n]{5,})/gm)
  if (absPathMatch && absPathMatch.length > 0) {
    issues.push({ severity: 'warning', code: 'ABSOLUTE_PATH_REF', message: `Contains ${absPathMatch.length} absolute path reference(s)`, suggestion: 'Use relative paths instead' })
    score -= 15
  }

  // 8. File count / size
  const files = await countFiles(skill.path)
  if (files.count > 100) {
    issues.push({ severity: 'warning', code: 'TOO_MANY_FILES', message: `${files.count} files in skill directory`, suggestion: 'Consider reducing file count' })
    score -= 10
  }
  if (files.totalSize > 10 * 1024 * 1024) {
    issues.push({ severity: 'warning', code: 'LARGE_SKILL', message: `Total size: ${Math.round(files.totalSize / 1024 / 1024)}MB`, suggestion: 'Consider removing large files' })
    score -= 10
  }

  // 9. Deployment health
  let hasDeployments = false
  for (const [agent, deps] of Object.entries(skill.deployments)) {
    for (const dep of deps) {
      hasDeployments = true
      try {
        await fs.access(dep.deployedPath)
      } catch {
        issues.push({ severity: 'error', code: 'STALE_DEPLOYMENT', message: `Deployment to ${agent}/${dep.scope} is stale: path missing`, suggestion: 'Redeploy or undeploy' })
        score -= 20
      }
    }
  }

  if (!hasDeployments) {
    issues.push({ severity: 'info', code: 'NOT_DEPLOYED', message: 'Skill is not deployed to any IDE' })
    score -= 2
  }

  // 10. Category
  if (!skill.category) {
    issues.push({ severity: 'info', code: 'NO_CATEGORY', message: 'No category assigned' })
    score -= 3
  }

  return finalize(score, issues)
}

function finalize(score: number, issues: SkillHealthIssue[]): SkillHealth {
  score = Math.max(0, Math.min(100, score))
  const level = score >= 80 ? 'green' : score >= 50 ? 'yellow' : 'red'
  return { score, level, issues, lastCheckedAt: new Date().toISOString() }
}

async function countFiles(dir: string): Promise<{ count: number; totalSize: number }> {
  let count = 0
  let totalSize = 0

  async function walk(d: string) {
    let entries: string[]
    try { entries = await fs.readdir(d) } catch { return }
    for (const entry of entries) {
      const full = path.join(d, entry)
      let st
      try { st = await fs.stat(full) } catch { continue }
      if (st.isDirectory()) { await walk(full) }
      else if (st.isFile()) { count++; totalSize += st.size }
    }
  }

  await walk(dir)
  return { count, totalSize }
}
