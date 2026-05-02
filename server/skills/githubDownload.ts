/**
 * Download and extract a GitHub repository archive.
 */
import fs from 'fs/promises'
import { createWriteStream } from 'fs'
import path from 'path'
import os from 'os'
import { pipeline } from 'stream/promises'
import { Readable } from 'stream'
import type { DownloadedRepo } from './types.js'
import { getGithubBaseUrl } from './githubProxy.js'

function getTmpBase(): string {
  return process.platform === 'win32'
    ? path.join(process.env.SYSTEMDRIVE || 'C:', 'temp', 'skill-hub')
    : os.tmpdir()
}

export async function downloadGithubRepoZip(
  owner: string,
  repo: string,
  ref?: string,
): Promise<DownloadedRepo> {
  const baseUrl = getGithubBaseUrl()
  const apiBase = baseUrl === 'https://github.com'
    ? 'https://api.github.com'
    : baseUrl.replace(/\/$/, '') + '/api/v3'

  // Resolve ref to commit SHA
  const branch = ref || 'main'
  let commit: string | undefined
  let resolvedRef = branch

  try {
    const commitRes = await fetch(`${apiBase}/repos/${owner}/${repo}/commits/${branch}`, {
      headers: { Accept: 'application/vnd.github.v3+json', 'User-Agent': 'skill-hub' },
    })
    if (commitRes.ok) {
      const data = await commitRes.json() as { sha: string }
      commit = data.sha
    } else if (!ref) {
      // Try master as fallback
      const masterRes = await fetch(`${apiBase}/repos/${owner}/${repo}/commits/master`, {
        headers: { Accept: 'application/vnd.github.v3+json', 'User-Agent': 'skill-hub' },
      })
      if (masterRes.ok) {
        const data = await masterRes.json() as { sha: string }
        commit = data.sha
        resolvedRef = 'master'
      }
    }
  } catch { /* proceed without commit SHA */ }

  const downloadRef = commit || resolvedRef
  const tmpDir = path.join(getTmpBase(), `dl-${Date.now()}`)
  await fs.mkdir(tmpDir, { recursive: true })

  try {
    const { execSync } = await import('child_process')

    if (process.platform === 'win32') {
      const zipUrl = `${baseUrl}/${owner}/${repo}/archive/${downloadRef}.zip`
      const res = await fetch(zipUrl, { headers: { 'User-Agent': 'skill-hub' } })
      if (!res.ok) throw new Error(`GitHub download failed: HTTP ${res.status} from ${zipUrl}`)
      const zipPath = path.join(tmpDir, 'archive.zip')
      const body = res.body
      if (!body) throw new Error('Empty response body')
      await pipeline(Readable.fromWeb(body as any), createWriteStream(zipPath))
      execSync(
        `powershell -NoProfile -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${tmpDir}' -Force"`,
        { stdio: 'pipe', timeout: 120_000 },
      )
    } else {
      const tarUrl = `${baseUrl}/${owner}/${repo}/archive/${downloadRef}.tar.gz`
      const res = await fetch(tarUrl, { headers: { 'User-Agent': 'skill-hub' } })
      if (!res.ok) throw new Error(`GitHub download failed: HTTP ${res.status} from ${tarUrl}`)
      const tarPath = path.join(tmpDir, 'archive.tar.gz')
      const body = res.body
      if (!body) throw new Error('Empty response body')
      await pipeline(Readable.fromWeb(body as any), createWriteStream(tarPath))
      execSync(`tar -xzf "${tarPath}" -C "${tmpDir}"`, { stdio: 'pipe' })
    }

    // Find the extracted root directory
    const entries = await fs.readdir(tmpDir)
    const dirs: string[] = []
    for (const e of entries) {
      const st = await fs.stat(path.join(tmpDir, e))
      if (st.isDirectory()) dirs.push(e)
    }

    const rootDir = dirs.length === 1 ? path.join(tmpDir, dirs[0]) : tmpDir

    return { tempDir: tmpDir, rootDir, owner, repo, ref: resolvedRef, commit }
  } catch (err) {
    // Clean up on failure
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
    throw err
  }
}

export async function cleanupDownload(downloaded: DownloadedRepo): Promise<void> {
  await fs.rm(downloaded.tempDir, { recursive: true, force: true }).catch(() => {})
}
