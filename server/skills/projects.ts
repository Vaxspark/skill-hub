/**
 * Project Store
 *
 * Tracks which skills and MCPs are deployed to specific projects.
 * Persisted at ~/.config/skill-hub/projects.json with atomic writes.
 */
import fs from 'fs/promises'
import path from 'path'
import os from 'os'

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ProjectRecord {
  id: string
  name: string
  path: string
  agents: string[]
  skills: string[]
  mcps?: string[]
  updatedAt: string
}

export interface ProjectStoreFile {
  schemaVersion: 1
  projects: ProjectRecord[]
}

// ─── Paths ───────────────────────────────────────────────────────────────────

function getProjectStorePath(): string {
  return path.join(os.homedir(), '.config', 'skill-hub', 'projects.json')
}

// ─── I/O ─────────────────────────────────────────────────────────────────────

function stripBom(raw: string): string {
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

async function atomicWriteJson(filePath: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const tmp = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  )
  await fs.writeFile(tmp, JSON.stringify(value, null, 2) + '\n', 'utf-8')
  try {
    await fs.rename(tmp, filePath)
  } catch {
    await fs.writeFile(filePath, JSON.stringify(value, null, 2) + '\n', 'utf-8')
    await fs.rm(tmp, { force: true }).catch(() => {})
  }
}

export async function loadProjectStore(): Promise<ProjectStoreFile> {
  const filePath = getProjectStorePath()
  try {
    const raw = stripBom(await fs.readFile(filePath, 'utf-8')).trim()
    if (!raw) return { schemaVersion: 1, projects: [] }
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.projects)) {
      return { schemaVersion: 1, projects: parsed.projects }
    }
    return { schemaVersion: 1, projects: [] }
  } catch {
    return { schemaVersion: 1, projects: [] }
  }
}

async function saveProjectStore(store: ProjectStoreFile): Promise<void> {
  await atomicWriteJson(getProjectStorePath(), store)
}

// ─── CRUD ────────────────────────────────────────────────────────────────────

export async function listProjects(): Promise<ProjectRecord[]> {
  return (await loadProjectStore()).projects
}

export async function getProject(projectPath: string): Promise<ProjectRecord | undefined> {
  const store = await loadProjectStore()
  return store.projects.find((p) => p.path === projectPath)
}

export async function upsertProject(project: ProjectRecord): Promise<ProjectRecord> {
  const store = await loadProjectStore()
  const idx = store.projects.findIndex((p) => p.path === project.path)
  if (idx >= 0) {
    store.projects[idx] = project
  } else {
    store.projects.push(project)
  }
  await saveProjectStore(store)
  return project
}

export async function removeProject(projectPath: string): Promise<boolean> {
  const store = await loadProjectStore()
  const idx = store.projects.findIndex((p) => p.path === projectPath)
  if (idx < 0) return false
  store.projects.splice(idx, 1)
  await saveProjectStore(store)
  return true
}

export async function addSkillToProject(
  projectPath: string,
  skillId: string,
  agent: string,
): Promise<void> {
  const store = await loadProjectStore()
  let project = store.projects.find((p) => p.path === projectPath)
  if (!project) {
    project = {
      id: path.basename(projectPath).toLowerCase().replace(/\s/g, '-'),
      name: path.basename(projectPath),
      path: projectPath,
      agents: [agent],
      skills: [skillId],
      updatedAt: new Date().toISOString(),
    }
    store.projects.push(project)
  } else {
    if (!project.skills.includes(skillId)) project.skills.push(skillId)
    if (!project.agents.includes(agent)) project.agents.push(agent)
    project.updatedAt = new Date().toISOString()
  }
  await saveProjectStore(store)
}

export async function removeSkillFromProject(
  projectPath: string,
  skillId: string,
): Promise<void> {
  const store = await loadProjectStore()
  const project = store.projects.find((p) => p.path === projectPath)
  if (!project) return
  project.skills = project.skills.filter((s) => s !== skillId)
  project.updatedAt = new Date().toISOString()
  await saveProjectStore(store)
}
