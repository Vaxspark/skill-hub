import path from 'path'
import os from 'os'
import type { McpAdapter, McpReadContext } from './types.js'
import type { McpServer } from '../types.js'
import {
  applySectionServers,
  inferProjectFromConfig,
  nativeFromServer,
  readSectionServers,
  retractSectionServers,
  serverFromNative,
} from './jsonHelpers.js'

function userConfigPath(): string | null {
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Code', 'User', 'mcp.json')
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    return path.join(appData, 'Code', 'User', 'mcp.json')
  }
  return path.join(os.homedir(), '.config', 'Code', 'User', 'mcp.json')
}

function contextFor(configPath: string): McpReadContext {
  const globalPath = userConfigPath()
  const projectPath = globalPath && path.normalize(configPath) === path.normalize(globalPath)
    ? undefined
    : inferProjectFromConfig(configPath, ['.vscode', 'mcp.json'])
  return {
    agent: 'vscode',
    scope: projectPath ? 'project' : 'global',
    projectPath,
    configPath,
  }
}

export const vscodeAdapter: McpAdapter = {
  id: 'vscode',
  label: 'VS Code / Copilot',
  supportsGlobal: true,
  supportsProject: true,
  getGlobalConfigPath: userConfigPath,
  getProjectConfigPath: (projectPath: string) => path.join(projectPath, '.vscode', 'mcp.json'),
  readConfig: (configPath: string) => readSectionServers(configPath, 'servers', contextFor(configPath)),
  applyServers: (configPath: string, servers: McpServer[]) =>
    applySectionServers(configPath, 'servers', servers, vscodeAdapter.toNativeServer),
  retractServers: (configPath: string, serverNames: string[]) =>
    retractSectionServers(configPath, 'servers', serverNames),
  toNativeServer: (server: McpServer) => nativeFromServer(server, true),
  fromNativeServer: (name: string, raw: unknown, context: McpReadContext) =>
    serverFromNative(name, raw, { ...context, agent: 'vscode' }),
}
