// How a session is named on the display: its name (the title its app gives it) on top, the project below;
// without a title the project is the name. A project may be empty: a chat the app keeps without one.
// Pure, so the tests can use it; used for agents, cards and answers alike. Sessions of the same name get
// something behind it that tells them apart (tellApart). Whose agent it is: the provider's name, and
// "Codex CLI" for a session of Codex' command line.
//
// SPDX-License-Identifier: Apache-2.0

import type { Provider, SessionView } from '../../src/shared/protocol.js';
import type { Texts } from './i18n.ts';
import { startOf } from './time.ts';

export function providerName(provider: Provider, terminal: boolean, texts: Pick<Texts, 'providers' | 'codexCli'>): string {
  return terminal ? texts.codexCli : texts.providers[provider];
}

/** Where a session is open, for "Open in …": its agent's own app, or T3 Code. */
export function appName(session: Pick<SessionView, 'provider' | 'terminal' | 'inT3'>, texts: Pick<Texts, 'providers' | 'codexCli' | 't3Code'>): string {
  return session.inT3 ? texts.t3Code : providerName(session.provider, session.terminal, texts);
}

export function naming(projectName: string, title: string | null, sessionId: string): { name: string; project: string } {
  const trimmed = title?.trim();
  if (trimmed) return { name: trimmed, project: trimmed === projectName ? '' : projectName };
  return { name: projectName || sessionId.slice(0, 8), project: '' };
}

type Named = Pick<SessionView, 'id' | 'project' | 'title' | 'cwd' | 'startedAt'>;

/**
 * What tells sessions of the same name apart, by their ids; a name nobody shares needs nothing. The folder, when
 * no other of them is in it; else since when the session is known ("since 14:05"); else the end of its id (the
 * start of Codex' ids is a time, and the same for many).
 */
export function tellApart(sessions: Named[], now: number, texts: Texts): Map<string, string> {
  const byName = new Map<string, Named[]>();
  for (const session of sessions) {
    const { name } = naming(session.project, session.title, session.id);
    byName.set(name, [...(byName.get(name) ?? []), session]);
  }
  const extras = new Map<string, string>();
  for (const [name, same] of byName) {
    if (same.length < 2) continue;
    const folders = same.map((s) => s.cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? '');
    const starts = same.map((s) => (s.startedAt === null ? '' : texts.startedAt(startOf(s.startedAt, now, texts))));
    const alone = (list: string[], i: number) => (list[i] !== '' && list.indexOf(list[i]!) === list.lastIndexOf(list[i]!) ? list[i]! : null);
    same.forEach((session, i) => {
      const folder = alone(folders, i);
      extras.set(session.id, (folder !== name ? folder : null) ?? alone(starts, i) ?? session.id.slice(-4));
    });
  }
  return extras;
}

/** A model as people say it: "claude-opus-5-6" is "Opus 5.6"; any other name stays as it is. */
export function modelName(model: string): string {
  const parts = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?(?:\[1m\])?$/.exec(model);
  if (!parts) return model;
  const [, family = '', major, minor] = parts;
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor === undefined ? '' : `.${minor}`}`;
}

/** An MCP tool's name in its parts, mcp__<server>__<tool>; null for any other tool. */
export function mcpName(tool: string): { server: string; name: string } | null {
  if (!tool.startsWith('mcp__')) return null;
  const [, server = '', ...rest] = tool.split('__');
  return { server, name: rest.join('__') };
}
