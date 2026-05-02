/**
 * Unified Project Profile Store.
 *
 * Persisted at ~/.config/skill-hub/projects.json
 * Projects are first-class containers for skills + MCPs.
 */
import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import crypto from 'crypto'
import type { ProjectProfile, ProjectStoreFile, ResourceType } from './types.js'

// ─── Paths ───────────────────────────────────────────────────────────────────

function getProjectsPath(): string {
  return path.join(os.homedir(), '.config', 'skill-hub', 'projects.json')
}

// ─── Atomic I/O ──────────────────────────────────────────────────────────────

function stripBom(raw: string): string {
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

async function atomicWrite(filePath: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const data = JSON.stringify(value, null, 2) + '\n'
  const tmp = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  )
  await fs.writeFile(tmp, data, 'utf-8')
  try {
    await fs.rename(tmp, filePath)
  } catch {
    await fs.writeFile(filePath, data, 'utf-8')
    await fs.rm(tmp, { force: true }).catch(() => {})
  }
}

// ─── CRUD ────────────────────────────────────────────────────────────────────

export async function loadProjects(): Promise<ProjectStoreFile> {
  try {
    const raw = stripBom(await fs.readFile(getProjectsPath(), 'utf-8')).trim()
    if (!raw) return { version: 1, projects: [] }
    const parsed = JSON.parse(raw)
    if (parsed && Array.isArray(parsed.projects)) {
      return { version: 1, projects: parsed.projects }
    }
    return { version: 1, projects: [] }
  } catch {
    return { version: 1, projects: [] }
  }
}

export async function saveProjects(store: ProjectStoreFile): Promise<void> {
  await atomicWrite(getProjectsPath(), { version: 1, projects: store.projects })
}

export async function listProjects(): Promise<ProjectProfile[]> {
  const store = await loadProjects()
  return store.projects
}

export async function getProjectByPath(projectPath: string): Promise<ProjectProfile | undefined> {
  const store = await loadProjects()
  const norm = path.resolve(projectPath).toLowerCase()
  return store.projects.find((p) => path.resolve(p.path).toLowerCase() === norm)
}

export async function getProjectById(id: string): Promise<ProjectProfile | undefined> {
  const store = await loadProjects()
  return store.projects.find((p) => p.id === id)
}

export async function upsertProject(profile: ProjectProfile): Promise<ProjectProfile> {
  const store = await loadProjects()
  const idx = store.projects.findIndex((p) => p.id === profile.id)
  if (idx >= 0) {
    store.projects[idx] = profile
  } else {
    store.projects.push(profile)
  }
  await saveProjects(store)
  return profile
}

export async function removeProject(id: string): Promise<ProjectProfile | undefined> {
  const store = await loadProjects()
  const idx = store.projects.findIndex((p) => p.id === id)
  if (idx < 0) return undefined
  const [removed] = store.projects.splice(idx, 1)
  await saveProjects(store)
  return removed
}

export async function addResourceToProject(
  projectPath: string,
  resourceId: string,
  type: ResourceType,
): Promise<ProjectProfile> {
  const store = await loadProjects()
  const norm = path.resolve(projectPath).toLowerCase()
  let profile = store.projects.find((p) => path.resolve(p.path).toLowerCase() === norm)

  if (!profile) {
    profile = {
      id: crypto.randomUUID(),
      name: path.basename(projectPath),
      path: projectPath,
      agents: [],
      resources: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    store.projects.push(profile)
  }

  const exists = profile.resources.find((r) => r.resourceId === resourceId)
  if (!exists) {
    profile.resources.push({ resourceId, type, enabled: true })
    profile.updatedAt = new Date().toISOString()
  }

  await saveProjects(store)
  return profile
}

export async function removeResourceFromProject(
  projectPath: string,
  resourceId: string,
): Promise<ProjectProfile | undefined> {
  const store = await loadProjects()
  const norm = path.resolve(projectPath).toLowerCase()
  const profile = store.projects.find((p) => path.resolve(p.path).toLowerCase() === norm)
  if (!profile) return undefined

  const before = profile.resources.length
  profile.resources = profile.resources.filter((r) => r.resourceId !== resourceId)
  if (profile.resources.length !== before) {
    profile.updatedAt = new Date().toISOString()
    await saveProjects(store)
  }
  return profile
}

export async function syncProjectDeployments(
  projectPath: string,
  deployedResourceIds: Array<{ resourceId: string; type: ResourceType }>,
): Promise<ProjectProfile> {
  const store = await loadProjects()
  const norm = path.resolve(projectPath).toLowerCase()
  let profile = store.projects.find((p) => path.resolve(p.path).toLowerCase() === norm)

  if (!profile) {
    profile = {
      id: crypto.randomUUID(),
      name: path.basename(projectPath),
      path: projectPath,
      agents: [],
      resources: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    store.projects.push(profile)
  }

  profile.resources = deployedResourceIds.map(({ resourceId, type }) => ({
    resourceId,
    type,
    enabled: true,
  }))
  profile.updatedAt = new Date().toISOString()

  await saveProjects(store)
  return profile
}
