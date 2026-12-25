// Characters that show nothing or turn the text around them. In a command they make the card show something
// else than what will run, so the display writes them out: ‹U+202E›. What agents, web pages and pull
// requests write goes through here on its way into the page (el in dom.ts).
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Control characters, all that Unicode calls ignorable (zero width, fillers, variation selectors, tags) or
 * a control of the writing direction, line and paragraph separators, broken surrogates, and a few that are
 * blank without being called so. Tab and line feed stay: a text may have lines.
 */
const HIDDEN = String.raw`(?![\t\n])[\p{Cc}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}\p{Zl}\p{Zp}\p{Cs}\u2800\uFFF9-\uFFFB]`;

const PICTURE = String.raw`\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?`;
/** Where such characters belong: a Windows line end, a keycap, an emoji and several joined to one. */
const USUAL = String.raw`\r\n|[0-9#*]\uFE0F\u20E3|${PICTURE}(?:\u200D${PICTURE})*`;

const ANY_HIDDEN = new RegExp(HIDDEN, 'u');
const USUAL_OR_HIDDEN = new RegExp(`(${USUAL})|${HIDDEN}`, 'gu');

/** The text with every hidden character written out. */
export function visible(text: string): string {
  if (!ANY_HIDDEN.test(text)) return text;
  return text.replace(USUAL_OR_HIDDEN, (found: string, usual: string | undefined) =>
    usual === undefined ? `‹U+${found.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}›` : found,
  );
}

/** Whether any text in a request's input, names of parameters included, has hidden characters. */
export function hasHidden(input: unknown): boolean {
  // A list instead of recursion: the depth of the input is not ours.
  const open: unknown[] = [input];
  while (open.length > 0) {
    const value = open.pop();
    if (typeof value === 'string') {
      if (visible(value) !== value) return true;
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, inner] of Object.entries(value)) open.push(key, inner);
    }
  }
  return false;
}
