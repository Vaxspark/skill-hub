import fs from 'fs/promises'
import path from 'path'

export interface SafePatchResult {
  filePath: string
  backupPath?: string
}

function stripBom(raw: string): string {
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

async function readJsonObject(filePath: string): Promise<Record<string, unknown>> {
  try {
    const raw = stripBom(await fs.readFile(filePath, 'utf-8')).trim()
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Expected JSON object in ${filePath}`)
    }
    return parsed as Record<string, unknown>
  } catch (err: any) {
    if (err?.code === 'ENOENT') return {}
    throw err
  }
}

function stamp(): string {
  return new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
}

export async function safePatchJsonFile(
  filePath: string,
  sectionKey: 'mcpServers' | 'servers',
  patcher: (section: Record<string, unknown>, root: Record<string, unknown>) => void,
): Promise<SafePatchResult> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })

  let existed = true
  try {
    await fs.access(filePath)
  } catch {
    existed = false
  }

  const root = await readJsonObject(filePath)
  const previous = root[sectionKey]
  const section =
    previous && typeof previous === 'object' && !Array.isArray(previous)
      ? { ...(previous as Record<string, unknown>) }
      : {}

  const backupPath = existed ? `${filePath}.bak.${stamp()}` : undefined
  if (backupPath) await fs.copyFile(filePath, backupPath)

  const tmp = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  )

  try {
    patcher(section, root)
    root[sectionKey] = section
    const data = JSON.stringify(root, null, 2) + '\n'
    JSON.parse(data)
    await fs.writeFile(tmp, data, 'utf-8')
    await fs.rename(tmp, filePath)

    const verifyRaw = stripBom(await fs.readFile(filePath, 'utf-8'))
    JSON.parse(verifyRaw)
    return { filePath, backupPath }
  } catch (err) {
    try {
      await fs.rm(tmp, { force: true })
    } catch {}
    if (backupPath) {
      try {
        await fs.copyFile(backupPath, filePath)
      } catch {}
    }
    throw err
  }
}
