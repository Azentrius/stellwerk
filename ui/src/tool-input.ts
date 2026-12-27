// The complete input of a permission request in one box, laid out by tool: a shell command in full, a file change
// with path and its old and new text, an MCP call's parameters. Whatever a layout does not show follows as "More
// parameters". Nothing Claude Code sent is folded away, so the box's end is the end of what is asked, and Allow
// can wait for it (queue.ts). Characters that show nothing or turn the text are written out, and a label above the
// box says so, as they may stand further down in it.
//
// SPDX-License-Identifier: Apache-2.0

import { el, label } from './dom.ts';
import type { Texts } from './i18n.ts';
import { state } from './states.ts';
import { hasHidden } from './visible.ts';

type Input = Record<string, unknown>;

/** An MCP tool's name in its parts, mcp__<server>__<tool>; null for any other tool. */
function mcpName(tool: string): { server: string; name: string } | null {
  if (!tool.startsWith('mcp__')) return null;
  const [, server = '', ...rest] = tool.split('__');
  return { server, name: rest.join('__') };
}

/**
 * Which tool is asked for, complete and once: "Tool Bash", for an MCP tool with its server. When the server goes
 * by another name than the one in the tool's full name, that full name follows.
 */
export function renderToolName(tool: string, mcpServer: string | null, texts: Texts): HTMLElement {
  const line = el('p', 'card__tool');
  const part = (name: string, value: string) => {
    const node = el('span', 'card__tool-part');
    node.append(el('span', 'input__label', name), ' ', el('b', undefined, value));
    line.append(node);
  };
  const mcp = mcpName(tool);
  part(texts.tool, mcp?.name || tool);
  if (mcp?.name) {
    part(texts.server, mcpServer ?? mcp.server);
    if (mcpServer !== null && mcpServer !== mcp.server) line.append(el('span', 'input__label card__tool-part', tool));
  }
  return line;
}

/** Says that the input has hidden characters; null when it has none. */
export function hiddenNote(input: Input, texts: Texts): HTMLElement | null {
  if (!hasHidden(input)) return null;
  const note = el('p', 'input__hidden');
  note.append(label(state('warning', texts.hiddenCharacters)));
  return note;
}

export function renderToolInput(tool: string, input: Input, texts: Texts): HTMLElement {
  const box = el('div', 'input');
  const shown = new Set<string>();
  const take = (key: string): string | null => {
    const value = input[key];
    if (typeof value !== 'string') return null;
    shown.add(key);
    return value;
  };
  const field = (label: string, value: string | null, mono = false) => {
    if (value === null) return;
    const row = el('p', 'input__field');
    row.append(el('span', 'input__label', label), el('span', mono ? 'input__value az-mono' : 'input__value', value));
    box.append(row);
  };

  if (tool === 'Bash' || tool === 'PowerShell') {
    const description = take('description');
    if (description) box.append(el('p', 'input__note', description));
    const command = take('command');
    if (command !== null) box.append(code(command));
  } else if (tool === 'Edit') {
    field(texts.file, take('file_path'), true);
    const before = take('old_string');
    const after = take('new_string');
    if (input.replace_all === true) {
      shown.add('replace_all');
      box.append(el('p', 'input__note', texts.replaceAll));
    }
    if (before !== null || after !== null) box.append(change(before, after, texts));
  } else if (tool === 'MultiEdit') {
    field(texts.file, take('file_path'), true);
    if (Array.isArray(input.edits)) {
      shown.add('edits');
      const edits = input.edits.map((edit) => {
        const e = (edit ?? {}) as Input;
        return change(typeof e.old_string === 'string' ? e.old_string : null, typeof e.new_string === 'string' ? e.new_string : null, texts);
      });
      box.append(el('p', 'input__label', texts.changes(edits.length)), ...edits);
    }
  } else if (tool === 'Write') {
    field(texts.file, take('file_path'), true);
    const content = take('content');
    if (content !== null) box.append(el('p', 'input__label', texts.content), code(content));
  } else if (tool === 'NotebookEdit') {
    field(texts.file, take('notebook_path'), true);
    const source = take('new_source');
    if (source !== null) box.append(el('p', 'input__label', texts.content), code(source));
  } else if (tool === 'WebFetch') {
    field(texts.address, take('url'), true);
    const prompt = take('prompt');
    if (prompt) box.append(el('p', 'input__note', prompt));
  } else if (tool === 'WebSearch') {
    field(texts.query, take('query'));
  } else {
    box.append(code(json(input)));
    for (const key of Object.keys(input)) shown.add(key);
  }

  const more = Object.fromEntries(Object.entries(input).filter(([key]) => !shown.has(key)));
  if (Object.keys(more).length > 0) box.append(el('p', 'input__label', texts.moreParameters), code(json(more)));
  return box;
}

function code(text: string, className = 'code'): HTMLPreElement {
  return el('pre', className, text);
}

/** The old and the new text of one change, each named in words, not told apart by colour. */
function change(before: string | null, after: string | null, texts: Texts): HTMLElement {
  const box = el('div', 'change');
  if (before !== null) box.append(el('p', 'input__label', texts.before), code(before));
  if (after !== null) box.append(el('p', 'input__label', texts.after), code(after));
  return box;
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
