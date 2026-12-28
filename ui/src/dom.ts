// Small DOM helpers. Text from hook data only ever goes in as text, never as HTML, and with its hidden
// characters written out (visible.ts).
//
// SPDX-License-Identifier: Apache-2.0

import { ICONS, type IconName } from './icons.ts';
import { splitCode, type Problem, type State } from './states.ts';
import { visible } from './visible.ts';

const SVG = 'http://www.w3.org/2000/svg';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = visible(text);
  return node;
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`#${id} is missing`);
  return node as T;
}

/**
 * A list's bottom fades out while more of it is below, so its last entry can be read in full at the end. At
 * each render and as the list scrolls, not only with the next second. Returns whether more is below.
 */
export function fadeWhileMore(node: HTMLElement, className: string): boolean {
  const more = node.scrollHeight - node.scrollTop - node.clientHeight > 4;
  node.classList.toggle(className, more);
  return more;
}

/** An icon of the design system, as large as the text next to it and in its colour. */
export function icon(name: IconName, className = 'az-icon'): SVGSVGElement {
  const [viewBox, d] = ICONS[name];
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

/** A state as the design system's label: tint, icon and word say the same. Strong: filled, to stand out. */
export function label(state: State, { strong = false } = {}): HTMLSpanElement {
  const node = el('span', state.tone === 'neutral' ? 'az-label' : `az-label az-label--${state.tone}${strong ? ' az-label--strong' : ''}`);
  if (state.icon) node.append(icon(state.icon));
  node.append(state.text);
  return node;
}

/**
 * A state as its icon alone, where a list has no room for the word: the word stays as the icon's name for
 * screen readers and as its tooltip. A state without an icon keeps the place, empty.
 */
export function stateIcon(state: State): HTMLSpanElement {
  const node = el('span', `entry__icon entry__icon--${state.tone}`);
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', state.text);
  node.title = state.text;
  if (state.icon) node.append(icon(state.icon));
  return node;
}

/**
 * An error as the design system's alert: what happened as its title, how to fix it below. A warning has
 * the attention tone and its triangle, and is not announced as an alert.
 */
export function alert(problem: Problem): HTMLDivElement {
  const tone = problem.tone ?? 'danger';
  // The design system's alert without a modifier is the note (info).
  const node = el('div', tone === 'info' ? 'az-alert' : `az-alert az-alert--${tone}`);
  node.setAttribute('role', tone === 'danger' ? 'alert' : 'status');
  const mark = el('span', 'az-alert__icon');
  mark.append(icon(({ info: 'info-circle', warning: 'exclamation-triangle', danger: 'exclamation-circle' } as const)[tone]));
  const body = el('p', 'az-alert__body');
  for (const part of splitCode(problem.fix)) body.append(part.code ? el('code', undefined, part.text) : part.text);
  node.append(mark, el('p', 'az-alert__title', problem.title), body);
  return node;
}

/**
 * An entry of the agents, answers and pull request lists: the name in bold and a time on top, the details
 * and the state below. With `entry--short` the stylesheet puts it all in one line. With `iconOnly` the
 * state is only its icon, in front of the name. `extra` stands behind the name and is never cut.
 */
export function entry(
  className: string,
  name: string,
  time: string,
  details: string,
  state: State,
  { iconOnly = false, extra = '' } = {},
): HTMLLIElement {
  const item = el('li', `entry ${className}`);
  const top = el('span', 'entry__line');
  top.append(el('span', 'entry__name', name), ...(extra ? [el('span', 'entry__extra', extra)] : []), el('span', 'entry__time', time));
  const bottom = el('span', 'entry__line');
  bottom.append(el('span', 'entry__details', details));
  if (iconOnly) item.append(stateIcon(state));
  else bottom.append(label(state));
  item.append(top, bottom);
  return item;
}
