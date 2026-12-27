// The end of an agent's last answer, for the display: its last one or two sentences as plain text, short
// enough for two lines of a session's row. The Markdown marks go, the words stay. Pure. The hub keeps the
// result in memory only: it is in no file and no log.
//
// SPDX-License-Identifier: Apache-2.0

/** The most characters of an answer the hub keeps. */
export const MAX_LAST_WORDS = 300;
/** Only this much of an answer's end is looked at. */
const TAIL = 4000;

/** The last one or two sentences of an answer; null when it says nothing in words. */
export function lastWords(message: string | undefined): string | null {
  if (!message) return null;
  const blocks = plain(message.slice(-TAIL)).split(/\n\s*\n/).map((block) => block.replace(/\s+/g, ' ').trim());
  const last = blocks.filter((block) => /[\p{L}\p{N}]/u.test(block)).at(-1);
  if (!last) return null;
  const sentences = last.split(/(?<=[.!?…]["'“”»)]*)\s+(?=["'„“«(]*[\p{Lu}\p{N}])/u);
  let words = sentences.at(-1)!;
  const before = sentences.at(-2);
  if (before && before.length + 1 + words.length <= MAX_LAST_WORDS) words = `${before} ${words}`;
  return cut(words);
}

/**
 * Without the marks of Markdown: code blocks and tables go, links keep their text, lists and headings their words;
 * a heading and each item of a list stand for themselves.
 */
function plain(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/^ {0,3}(```|~~~)[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, '\n')
    .replace(/^[ \t]*\|.*$/gm, '')
    .replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, '')
    .replace(/!?\[([^[\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+(.*)$/gm, '\n$1\n')
    .replace(/^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+/gm, '\n')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, '$2')
    .replace(/(?<![\p{L}\p{N}*])\*(?=\S)([^*\n]*?\S)\*(?![\p{L}\p{N}*])/gu, '$1')
    .replace(/`+([^`\n]*)`+/g, '$1');
}

/** At most MAX_LAST_WORDS characters, never half of one; what is left out shows as "…". */
function cut(text: string): string {
  const characters = [...text];
  return characters.length <= MAX_LAST_WORDS ? text : `${characters.slice(0, MAX_LAST_WORDS - 1).join('').trimEnd()}…`;
}
