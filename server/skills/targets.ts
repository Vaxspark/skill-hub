/**
 * IDE deployment targets for skills.
 * Reuses agent data from scanner/agents.ts where possible.
 */
import type { SkillTarget } from './types.js'

export const SKILL_TARGETS: SkillTarget[] = [
  { id: 'claude-code', displayName: 'Claude Code', skillsDir: '.claude/skills', defaultScope: 'global', supportsGlobal: true, supportsProject: true },
  { id: 'codex', displayName: 'Codex', skillsDir: '.codex/skills', defaultScope: 'global', supportsGlobal: true, supportsProject: true },
  { id: 'cursor', displayName: 'Cursor', skillsDir: '.cursor/skills', defaultScope: 'project', supportsGlobal: true, supportsProject: true },
  { id: 'vscode', displayName: 'GitHub Copilot / VS Code', skillsDir: '.github/skills', defaultScope: 'project', supportsGlobal: false, supportsProject: true },
  { id: 'windsurf', displayName: 'Windsurf', skillsDir: '.windsurf/skills', defaultScope: 'project', supportsGlobal: true, supportsProject: true },
  { id: 'continue', displayName: 'Continue', skillsDir: '.continue/skills', defaultScope: 'project', supportsGlobal: true, supportsProject: true },
  { id: 'trae', displayName: 'Trae', skillsDir: '.trae/skills', defaultScope: 'project', supportsGlobal: true, supportsProject: true },
  { id: 'kiro', displayName: 'Kiro', skillsDir: '.kiro/skills', defaultScope: 'project', supportsGlobal: true, supportsProject: true },
  { id: 'qoder', displayName: 'Qoder', skillsDir: '.qoder/skills', defaultScope: 'project', supportsGlobal: true, supportsProject: true },
  { id: 'roo', displayName: 'Roo Code', skillsDir: '.roo/skills', defaultScope: 'project', supportsGlobal: true, supportsProject: true },
  { id: 'gemini-cli', displayName: 'Gemini CLI', skillsDir: '.gemini/skills', defaultScope: 'global', supportsGlobal: true, supportsProject: true },
  { id: 'universal', displayName: 'Universal Agents', skillsDir: '.agents/skills', defaultScope: 'project', supportsGlobal: true, supportsProject: true },
]

export function getSkillTarget(id: string): SkillTarget | undefined {
  return SKILL_TARGETS.find((t) => t.id === id)
}

export function listSkillTargets(): SkillTarget[] {
  return [...SKILL_TARGETS]
}
