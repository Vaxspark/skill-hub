import type { McpAdapter } from './types.js'
import { claudeCodeAdapter } from './claudeCode.js'
import { cursorAdapter } from './cursor.js'
import { vscodeAdapter } from './vscode.js'
import { windsurfAdapter } from './windsurf.js'
import { traeAdapter } from './trae.js'
import { aiemAdapter } from './aiem.js'

export const MCP_ADAPTERS: McpAdapter[] = [
  claudeCodeAdapter,
  cursorAdapter,
  vscodeAdapter,
  windsurfAdapter,
  traeAdapter,
  aiemAdapter,
]

const AGENT_ALIASES: Record<string, string> = {
  copilot: 'vscode',
  'github-copilot': 'vscode',
  'trae-cn': 'trae',
  codeium: 'windsurf',
}

export function canonicalMcpAgentId(agent: string): string {
  const id = String(agent || '').toLowerCase().trim()
  return AGENT_ALIASES[id] || id
}

export function getMcpAdapter(agent: string): McpAdapter | undefined {
  const canonical = canonicalMcpAgentId(agent)
  return MCP_ADAPTERS.find((adapter) => adapter.id === canonical)
}

export function supportedMcpAgents() {
  return MCP_ADAPTERS.map((adapter) => ({
    id: adapter.id,
    label: adapter.label,
    supportsGlobal: adapter.supportsGlobal,
    supportsProject: adapter.supportsProject,
  }))
}
