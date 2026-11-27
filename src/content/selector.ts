import { isOverlayElement } from './highlight';

export interface TypeSpec {
  tag: string;
  subType?: string;
}

export interface AttrCondition {
  key: string;
  pattern: string;
}

export type ParsedPos =
  | { kind: 'absolute'; index: number }
  | { kind: 'fromEnd'; index: number }
  | { kind: 'relativeAfter'; offset: number }
  | { kind: 'relativeBefore'; offset: number };

export interface TagQuery {
  pos: string;
  type: string;
  form?: string;
  attr?: string;
}

export interface GeneratedTagSelector {
  command: string;
  type: string;
  form?: string;
  attr: string;
  pos: number;
}

const REGEX_SPECIAL_CHARS = /[.+?^${}()|[\]\\]/g;

export function decodeImacrosString(raw: string): string {
  return raw
    .replace(/<SP>/gi, ' ')
    .replace(/<BR>/gi, '\n')
    .replace(/<TAB>/gi, '\t');
}

export function encodeImacrosString(raw: string): string {
  return raw
    .replace(/\r?\n/g, '<BR>')
    .replace(/\t/g, '<TAB>')
    .replace(/ /g, '<SP>');
}

export function wildcardMatch(value: string, pattern: string): boolean {
  const decodedPattern = decodeImacrosString(pattern);
  if (decodedPattern === '*') {
    return true;
  }
  const regexSource = decodedPattern
    .split('*')
    .map((segment) => segment.replace(REGEX_SPECIAL_CHARS, '\\$&'))
    .join('.*');
  const matcher = new RegExp(`^${regexSource}$`, 'is');
  return matcher.test(value);
}

export function parseTypeSpec(typeStr: string): TypeSpec {
  const trimmed = typeStr.trim().toUpperCase();
  if (!trimmed || trimmed === '*') {
    return { tag: '*' };
  }
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx === -1) {
    return { tag: trimmed };
  }
  const tag = trimmed.slice(0, colonIdx).trim() || '*';
  const subType = trimmed.slice(colonIdx + 1).trim();
  return subType ? { tag, subType } : { tag };
}

export function matchesType(el: Element, spec: TypeSpec): boolean {
  if (spec.tag === '*') {
    return true;
  }
  const tagName = el.tagName.toUpperCase();
  if (tagName !== spec.tag) {
    return false;
  }
  if (!spec.subType || spec.subType === '*') {
    return true;
  }
  if (tagName === 'INPUT' || tagName === 'BUTTON') {
    const rawAttrType = el.getAttribute('type');
    const actualType = (
      rawAttrType ?? (tagName === 'INPUT' ? 'text' : 'submit')
    ).toUpperCase();
    return actualType === spec.subType;
  }
  return true;
}

export function parseAttrConditions(attrStr?: string): AttrCondition[] {
  if (!attrStr) {
    return [];
  }
  const trimmed = attrStr.trim();
  if (!trimmed || trimmed === '*') {
    return [];
  }

  const parts = trimmed.split('&&');
  const conditions: AttrCondition[] = [];

  for (const part of parts) {
    const token = part.trim();
    if (!token || token === '*') {
      continue;
    }
    const colonIdx = token.indexOf(':');
    if (colonIdx === -1) {
      conditions.push({ key: '__INVALID__', pattern: token });
      continue;
    }
    const key = token.slice(0, colonIdx).trim().toUpperCase();
    const pattern = token.slice(colonIdx + 1);
    if (!key) {
      conditions.push({ key: '__INVALID__', pattern: token });
      continue;
    }
    conditions.push({ key, pattern });
  }

  return conditions;
}

function getElementAttributeValues(el: Element, key: string): string[] {
  switch (key) {
    case '__INVALID__':
      return [];
    case 'TXT': {
      const normalized = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      return [normalized];
    }
    case 'HREF': {
      const values: string[] = [];
      const attrVal = el.getAttribute('href');
      if (attrVal !== null) values.push(attrVal);
      const propVal = (el as { href?: unknown }).href;
      if (typeof propVal === 'string' && propVal.length > 0 && propVal !== attrVal) {
        values.push(propVal);
      }
      return values;
    }
    case 'SRC': {
      const values: string[] = [];
      const attrVal = el.getAttribute('src');
      if (attrVal !== null) values.push(attrVal);
      const propVal = (el as { src?: unknown }).src;
      if (typeof propVal === 'string' && propVal.length > 0 && propVal !== attrVal) {
        values.push(propVal);
      }
      return values;
    }
    case 'ACTION': {
      const values: string[] = [];
      const attrVal = el.getAttribute('action');
      if (attrVal !== null) values.push(attrVal);
      const propVal = (el as { action?: unknown }).action;
      if (typeof propVal === 'string' && propVal !== attrVal) {
        values.push(propVal);
      }
      if (values.length === 0 && el.tagName.toUpperCase() === 'FORM') {
        values.push('');
      }
      return values;
    }
    case 'VALUE': {
      const values: string[] = [];
      if ('value' in el) {
        const propVal = (el as { value?: unknown }).value;
        if (typeof propVal === 'string') {
          values.push(propVal);
        }
      }
      const attrVal = el.getAttribute('value');
      if (attrVal !== null && !values.includes(attrVal)) {
        values.push(attrVal);
      }
      return values;
    }
    case 'CHECKED': {
      if ('checked' in el) {
        return [(el as { checked?: boolean }).checked ? 'true' : 'false'];
      }
      return [];
    }
    default: {
      const attrVal = el.getAttribute(key.toLowerCase());
      return attrVal !== null ? [attrVal] : [];
    }
  }
}

export function matchesConditions(
  el: Element,
  conditions: AttrCondition[],
): boolean {
  for (const cond of conditions) {
    const candidateValues = getElementAttributeValues(el, cond.key);
    if (candidateValues.length === 0) {
      return false;
    }
    const matched = candidateValues.some((val) => wildcardMatch(val, cond.pattern));
    if (!matched) {
      return false;
    }
  }
  return true;
}

export function matchesForm(el: Element, formStr?: string): boolean {
  if (!formStr) {
    return true;
  }
  const trimmed = formStr.trim();
  if (!trimmed || trimmed === '*') {
    return true;
  }

  const formProp = (el as { form?: Element | null }).form;
  const formEl = formProp ?? el.closest('form');
  if (!formEl) {
    return false;
  }

  if (trimmed.toUpperCase() === 'NOFORMNAME') {
    return !formEl.getAttribute('name');
  }

  const formConditions = parseAttrConditions(trimmed);
  return matchesConditions(formEl, formConditions);
}

export function parsePos(pos: string): ParsedPos {
  const trimmed = pos.trim().toUpperCase();
  if (trimmed.startsWith('R')) {
    const numeric = Number.parseInt(trimmed.slice(1), 10);
    if (!Number.isFinite(numeric) || numeric === 0) {
      throw new Error(`Invalid relative POS "${pos}".`);
    }
    return numeric > 0
      ? { kind: 'relativeAfter', offset: numeric }
      : { kind: 'relativeBefore', offset: Math.abs(numeric) };
  }

  const numeric = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(numeric) || numeric === 0) {
    throw new Error(`Invalid POS "${pos}".`);
  }
  return numeric > 0
    ? { kind: 'absolute', index: numeric }
    : { kind: 'fromEnd', index: Math.abs(numeric) };
}

export function findMatchingElements(
  doc: Document,
  query: Pick<TagQuery, 'type' | 'form' | 'attr'>,
): Element[] {
  const typeSpec = parseTypeSpec(query.type);
  const attrConditions = parseAttrConditions(query.attr);
  const selector = typeSpec.tag === '*' ? '*' : typeSpec.tag.toLowerCase();
  const rawElements = Array.from(doc.querySelectorAll(selector));

  return rawElements.filter((el) => {
    if (isOverlayElement(el)) {
      return false;
    }
    if (!matchesType(el, typeSpec)) {
      return false;
    }
    if (!matchesForm(el, query.form)) {
      return false;
    }
    return matchesConditions(el, attrConditions);
  });
}

export function findTagElement(
  doc: Document,
  query: TagQuery,
  lastAnchor?: Element | null,
): Element | null {
  const parsedPos = parsePos(query.pos);
  const candidates = findMatchingElements(doc, query);
  if (candidates.length === 0) {
    return null;
  }

  switch (parsedPos.kind) {
    case 'absolute':
      return candidates[parsedPos.index - 1] ?? null;

    case 'fromEnd':
      return candidates[candidates.length - parsedPos.index] ?? null;

    case 'relativeAfter': {
      if (!lastAnchor || !lastAnchor.isConnected || lastAnchor.ownerDocument !== doc) {
        return null;
      }
      const following = candidates.filter((el) => {
        if (el === lastAnchor) return false;
        const rel = lastAnchor.compareDocumentPosition(el);
        return (rel & 4 /* DOCUMENT_POSITION_FOLLOWING */) !== 0;
      });
      return following[parsedPos.offset - 1] ?? null;
    }

    case 'relativeBefore': {
      if (!lastAnchor || !lastAnchor.isConnected || lastAnchor.ownerDocument !== doc) {
        return null;
      }
      const preceding = candidates.filter((el) => {
        if (el === lastAnchor) return false;
        const rel = lastAnchor.compareDocumentPosition(el);
        const isPreceding = (rel & 2 /* DOCUMENT_POSITION_PRECEDING */) !== 0;
        const isAncestor = (rel & 8 /* DOCUMENT_POSITION_CONTAINS */) !== 0;
        return isPreceding && !isAncestor;
      });
      return preceding[preceding.length - parsedPos.offset] ?? null;
    }
  }
}

export function getElementImacrosType(el: Element): string {
  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT') {
    const inputType = (el.getAttribute('type') || 'text').toUpperCase();
    return `INPUT:${inputType}`;
  }
  return tag;
}

function buildFormSelectorForElement(el: Element): string | undefined {
  const formProp = (el as { form?: Element | null }).form;
  const formEl = formProp ?? el.closest('form');
  if (!formEl) {
    return undefined;
  }
  const formId = formEl.getAttribute('id')?.trim();
  if (formId) {
    return `ID:${encodeImacrosString(formId)}`;
  }
  const formName = formEl.getAttribute('name')?.trim();
  if (formName) {
    return `NAME:${encodeImacrosString(formName)}`;
  }
  const action = formEl.getAttribute('action')?.trim();
  if (action) {
    return `ACTION:${encodeImacrosString(action)}`;
  }
  return 'ACTION:*';
}

function buildPreferredAttr(el: Element, type: string): string {
  const id = el.getAttribute('id')?.trim();
  if (id) {
    return `ID:${encodeImacrosString(id)}`;
  }

  const name = el.getAttribute('name')?.trim();
  const valueAttr = el.getAttribute('value')?.trim();
  if (name) {
    if ((type === 'INPUT:RADIO' || type === 'INPUT:CHECKBOX') && valueAttr) {
      return `NAME:${encodeImacrosString(name)}&&VALUE:${encodeImacrosString(valueAttr)}`;
    }
    return `NAME:${encodeImacrosString(name)}`;
  }

  const testId = el.getAttribute('data-testid')?.trim();
  if (testId) {
    return `DATA-TESTID:${encodeImacrosString(testId)}`;
  }

  const ariaLabel = el.getAttribute('aria-label')?.trim();
  if (ariaLabel) {
    return `ARIA-LABEL:${encodeImacrosString(ariaLabel)}`;
  }

  const placeholder = el.getAttribute('placeholder')?.trim();
  if (placeholder) {
    return `PLACEHOLDER:${encodeImacrosString(placeholder)}`;
  }

  const href = el.getAttribute('href')?.trim();
  if (href && !href.toLowerCase().startsWith('javascript:')) {
    return `HREF:${encodeImacrosString(href)}`;
  }

  if (valueAttr && type !== 'INPUT:PASSWORD') {
    return `VALUE:${encodeImacrosString(valueAttr)}`;
  }

  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (text && type !== 'SELECT' && !type.startsWith('INPUT:')) {
    const truncated = text.length > 60 ? `${text.slice(0, 60)}*` : text;
    return `TXT:${encodeImacrosString(truncated)}`;
  }

  const classAttr = el.getAttribute('class')?.trim();
  if (classAttr) {
    const normalizedClasses = classAttr.split(/\s+/).slice(0, 3).join('<SP>');
    return `CLASS:${normalizedClasses}`;
  }

  return '*';
}

export function generateTagCommand(
  el: Element,
  encodedContent?: string,
): GeneratedTagSelector {
  const doc = el.ownerDocument ?? document;
  const type = getElementImacrosType(el);
  const form = buildFormSelectorForElement(el);
  const attr = buildPreferredAttr(el, type);

  const candidates = findMatchingElements(doc, { type, form, attr });
  const matchIdx = candidates.indexOf(el);
  const pos = matchIdx >= 0 ? matchIdx + 1 : 1;

  const parts = [`TAG`, `POS=${pos}`, `TYPE=${type}`];
  if (form) {
    parts.push(`FORM=${form}`);
  }
  parts.push(`ATTR=${attr}`);
  if (encodedContent !== undefined) {
    parts.push(`CONTENT=${encodedContent}`);
  }

  return {
    command: parts.join(' '),
    type,
    form,
    attr,
    pos,
  };
}

export function escapeCssIdent(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/([^\w-])/g, '\\$1');
}

function escapeAttrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function isUniqueSelector(doc: Document, selector: string, target: Element): boolean {
  try {
    const matches = doc.querySelectorAll(selector);
    return matches.length === 1 && matches[0] === target;
  } catch {
    return false;
  }
}

export function generateCssSelector(el: Element): string {
  const doc = el.ownerDocument ?? document;
  const id = el.getAttribute('id')?.trim();
  if (id) {
    const idSel = `#${escapeCssIdent(id)}`;
    if (isUniqueSelector(doc, idSel, el)) {
      return idSel;
    }
  }

  const testId = el.getAttribute('data-testid')?.trim();
  if (testId) {
    const testIdSel = `[data-testid="${escapeAttrValue(testId)}"]`;
    if (isUniqueSelector(doc, testIdSel, el)) {
      return testIdSel;
    }
  }

  const tag = el.tagName.toLowerCase();
  const name = el.getAttribute('name')?.trim();
  if (name) {
    const inputType = el.getAttribute('type')?.toLowerCase();
    const val = el.getAttribute('value');
    const nameSel =
      (inputType === 'radio' || inputType === 'checkbox') && val !== null
        ? `${tag}[name="${escapeAttrValue(name)}"][value="${escapeAttrValue(val)}"]`
        : `${tag}[name="${escapeAttrValue(name)}"]`;
    if (isUniqueSelector(doc, nameSel, el)) {
      return nameSel;
    }
  }

  const ariaLabel = el.getAttribute('aria-label')?.trim();
  if (ariaLabel) {
    const ariaSel = `${tag}[aria-label="${escapeAttrValue(ariaLabel)}"]`;
    if (isUniqueSelector(doc, ariaSel, el)) {
      return ariaSel;
    }
  }

  const segments: string[] = [];
  let current: Element | null = el;

  while (current && current.nodeType === 1 && current !== doc.documentElement) {
    const curId = current.getAttribute('id')?.trim();
    if (curId) {
      const idAnchor = `#${escapeCssIdent(curId)}`;
      segments.unshift(idAnchor);
      const candidate = segments.join(' > ');
      if (isUniqueSelector(doc, candidate, el)) {
        return candidate;
      }
      break;
    }

    const curTag = current.tagName.toLowerCase();
    const currentTagName = current.tagName;
    const parent: Element | null = current.parentElement;
    if (!parent) {
      segments.unshift(curTag);
      break;
    }

    const sameTagSiblings = Array.from(parent.children).filter(
      (child) => child.tagName === currentTagName,
    );
    if (sameTagSiblings.length === 1) {
      segments.unshift(curTag);
    } else {
      const nth = sameTagSiblings.indexOf(current) + 1;
      segments.unshift(`${curTag}:nth-of-type(${nth})`);
    }

    const candidate = segments.join(' > ');
    if (isUniqueSelector(doc, candidate, el)) {
      return candidate;
    }

    current = parent;
  }

  return segments.join(' > ') || tag;
}
