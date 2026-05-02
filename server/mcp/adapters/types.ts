import type { McpApplyOptions, McpApplyResult, McpServer, McpScope } from '../types.js'

export interface McpReadContext {
  agent: string
  scope: McpScope
  configPath: string
  projectPath?: string
}

export interface McpAdapter {
  id: string
  label: string

  supportsGlobal: boolean
  supportsProject: boolean

  getGlobalConfigPath(): string | null
  getProjectConfigPath(projectPath: string): string | null

  readConfig(configPath: string): Promise<McpServer[]>

  applyServers(
    configPath: string,
    servers: McpServer[],
    options?: McpApplyOptions,
  ): Promise<McpApplyResult>

  retractServers(configPath: string, serverNames: string[]): Promise<McpApplyResult>

  toNativeServer(server: McpServer): unknown

  fromNativeServer(name: string, raw: unknown, context: McpReadContext): McpServer
}
