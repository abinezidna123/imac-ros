import type { FbDetectedListing } from '../../shared/fb-marketplace';
import { isOverlayElement } from '../highlight';
import {
  ACTION_LABELS,
  findButtonOrMenuItemByLabels,
  isElementVisible,
  normalizeLabel,
  scoreLabelMatch,
} from './locators';

const PRICE_PATTERN =
  /(?:^|\s)(?:Rp\.?\s*[\d.,]+|IDR\s*[\d.,]+|\$\s*[\d.,]+|€\s*[\d.,]+|£\s*[\d.,]+|RM\s*[\d.,]+|SGD\s*[\d.,]+|Free|Gratis)(?:\s|$)/i;

const STATUS_KEYWORDS = [
  'active',
  'aktif',
  'sold',
  'terjual',
  'pending',
  'tertunda',
  'draft',
  'draf',
  'out of stock',
  'stok habis',
  'in stock',
  'available',
  'tersedia',
  'expired',
  'kedaluwarsa',
  'needs attention',
  'perlu perhatian',
];

const ACTION_BUTTON_LABELS_ALL: readonly string[] = [
  ...ACTION_LABELS.renew,
  ...ACTION_LABELS.deleteAndRelist,
  ...ACTION_LABELS.editListing,
  ...ACTION_LABELS.markSold,
  ...ACTION_LABELS.markAvailable,
  ...ACTION_LABELS.moreMenu,
];

export function extractItemIdFromHref(
  href: string | null | undefined,
): string | null {
  if (!href) {
    return null;
  }
  const match = /\/marketplace\/item\/([a-zA-Z0-9_-]+)/i.exec(href);
  return match ? match[1] : null;
}

function getDistinctItemIds(el: Element): Set<string> {
  const ids = new Set<string>();
  const links = Array.from(el.querySelectorAll('a[href*="/marketplace/item/"]'));
  for (const link of links) {
    const id = extractItemIdFromHref(link.getAttribute('href'));
    if (id) {
      ids.add(id);
    }
  }
  return ids;
}

function isLikelySingleListingCard(el: Element): boolean {
  if (!isElementVisible(el) || isOverlayElement(el)) {
    return false;
  }
  const tag = el.tagName.toUpperCase();
  if (tag === 'BODY' || tag === 'HTML' || tag === 'MAIN') {
    return false;
  }
  const text = (el.textContent ?? '').trim();
  if (text.length < 2) {
    return false;
  }
  const itemIds = getDistinctItemIds(el);
  if (itemIds.size > 1) {
    return false;
  }
  const hasListingLink = itemIds.size === 1;
  const hasInteractiveControl =
    el.querySelector('button, [role="button"], [role="menuitem"]') !== null;
  const hasHeading =
    el.querySelector('h1, h2, h3, h4, [role="heading"], [data-testid*="title" i]') !==
    null;

  return hasListingLink || hasInteractiveControl || hasHeading;
}

function deduplicateCardCandidates(candidates: HTMLElement[]): HTMLElement[] {
  const unique = Array.from(new Set(candidates));

  const withoutContainers = unique.filter((candidate) => {
    const nestedMatches = unique.filter(
      (other) => other !== candidate && candidate.contains(other),
    );
    return nestedMatches.length < 2;
  });

  return withoutContainers.filter((candidate) => {
    return !withoutContainers.some(
      (other) => other !== candidate && other.contains(candidate),
    );
  });
}

export function findListingCards(doc: Document = document): HTMLElement[] {
  const semanticSelector = '[data-testid*="listing" i], [role="listitem"], article';
  const semanticNodes = Array.from(doc.querySelectorAll<HTMLElement>(semanticSelector))
    .filter((node) => isLikelySingleListingCard(node));

  const semanticCards = deduplicateCardCandidates(semanticNodes);
  if (semanticCards.length > 0) {
    return semanticCards;
  }

  const fallbackCandidates: HTMLElement[] = [];
  const anchors = Array.from(
    doc.querySelectorAll<HTMLElement>('a[href*="/marketplace/item/"]'),
  );
  for (const anchor of anchors) {
    if (!isElementVisible(anchor)) {
      continue;
    }
    let container: HTMLElement | null = anchor.parentElement;
    let chosen: HTMLElement | null = null;
    while (container && container !== doc.body) {
      if (getDistinctItemIds(container).size > 1) {
        break;
      }
      if (container.querySelector('button, [role="button"]')) {
        chosen = container;
        break;
      }
      chosen = container;
      container = container.parentElement;
    }
    if (chosen) {
      fallbackCandidates.push(chosen);
    }
  }

  if (fallbackCandidates.length > 0) {
    return deduplicateCardCandidates(fallbackCandidates);
  }

  const actionControls = Array.from(
    doc.querySelectorAll<HTMLElement>('button, [role="button"]'),
  ).filter((btn) => {
    if (!isElementVisible(btn)) {
      return false;
    }
    const labelText = [
      btn.getAttribute('aria-label') ?? '',
      (btn.textContent ?? '').trim(),
    ];
    return scoreLabelMatch(labelText, ACTION_BUTTON_LABELS_ALL) > 0;
  });

  for (const control of actionControls) {
    let container: HTMLElement | null = control.parentElement;
    while (container && container !== doc.body) {
      if (
        container.querySelector('h1, h2, h3, h4, [role="heading"]') ||
        ((container.textContent ?? '').trim().length >
          (control.textContent ?? '').trim().length + 4 &&
          getDistinctItemIds(container).size <= 1)
      ) {
        fallbackCandidates.push(container);
        break;
      }
      container = container.parentElement;
    }
  }

  return deduplicateCardCandidates(fallbackCandidates);
}

function extractListingTitle(card: HTMLElement): string {
  const titleNode = card.querySelector<HTMLElement>(
    '[data-testid*="title" i], h1, h2, h3, h4, [role="heading"], a[href*="/marketplace/item/"]',
  );
  if (titleNode && isElementVisible(titleNode)) {
    const titleText = (titleNode.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (titleText) {
      return titleText;
    }
  }

  const textCandidates = Array.from(card.querySelectorAll('span, div, p, a'))
    .filter((node) => {
      if (!isElementVisible(node)) {
        return false;
      }
      if (node.closest('button, [role="button"], [role="menuitem"]')) {
        return false;
      }
      return node.children.length === 0;
    })
    .map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim())
    .filter((text) => {
      if (text.length < 2 || PRICE_PATTERN.test(text)) {
        return false;
      }
      if (STATUS_KEYWORDS.includes(normalizeLabel(text))) {
        return false;
      }
      return scoreLabelMatch([text], ACTION_BUTTON_LABELS_ALL) < 200;
    });

  return (
    textCandidates[0] ??
    (card.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
  );
}

function extractListingPrice(card: HTMLElement): string {
  const priceNode = card.querySelector<HTMLElement>('[data-testid*="price" i]');
  if (priceNode && isElementVisible(priceNode)) {
    const text = (priceNode.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text) {
      return text;
    }
  }

  const leafNodes = Array.from(card.querySelectorAll('span, div, p')).filter(
    (node) =>
      isElementVisible(node) &&
      node.children.length === 0 &&
      !node.closest('button, [role="button"]'),
  );
  for (const node of leafNodes) {
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (PRICE_PATTERN.test(text)) {
      return text;
    }
  }

  const fullMatch = PRICE_PATTERN.exec(card.textContent ?? '');
  return fullMatch ? fullMatch[0].trim() : '';
}

function extractListingStatus(card: HTMLElement): string {
  const statusNode = card.querySelector<HTMLElement>('[data-testid*="status" i]');
  if (statusNode && isElementVisible(statusNode)) {
    const text = (statusNode.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text) {
      return text;
    }
  }

  const leafNodes = Array.from(card.querySelectorAll('span, div, p')).filter(
    (node) =>
      isElementVisible(node) &&
      node.children.length === 0 &&
      !node.closest('button, [role="button"]'),
  );
  for (const node of leafNodes) {
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    const norm = normalizeLabel(text);
    if (STATUS_KEYWORDS.some((kw) => norm === kw || norm.includes(kw))) {
      return text;
    }
  }

  return '';
}

export function parseListingCard(
  card: HTMLElement,
  index: number,
): FbDetectedListing {
  const link = card.querySelector<HTMLAnchorElement>('a[href*="/marketplace/item/"]');
  const rawHref = link?.getAttribute('href') ?? undefined;
  const listingUrl = link?.href || rawHref;
  const itemId =
    extractItemIdFromHref(rawHref) ??
    card.getAttribute('data-listing-id') ??
    card.getAttribute('data-testid') ??
    card.id ??
    `listing-${index + 1}`;

  const title = extractListingTitle(card);
  const priceText = extractListingPrice(card);
  const statusText = extractListingStatus(card);

  const deleteRelistBtn = findButtonOrMenuItemByLabels(
    card,
    ACTION_LABELS.deleteAndRelist,
    { onlyEnabled: true },
  );
  const renewBtn = findButtonOrMenuItemByLabels(card, ACTION_LABELS.renew, {
    onlyEnabled: true,
  });

  const canDeleteAndRelist =
    Boolean(deleteRelistBtn) ||
    card.getAttribute('data-can-relist') === 'true' ||
    card.getAttribute('data-can-delete-and-relist') === 'true';
  const canRenew =
    (Boolean(renewBtn) && renewBtn !== deleteRelistBtn) ||
    card.getAttribute('data-can-renew') === 'true';

  return {
    id: itemId,
    title,
    priceText,
    statusText,
    canRenew,
    canDeleteAndRelist,
    listingUrl,
  };
}

export function cardMatchesFilter(
  card: HTMLElement,
  parsed: FbDetectedListing,
  filterQuery?: string,
): boolean {
  const query = filterQuery?.trim().toLowerCase();
  if (!query) {
    return true;
  }
  const haystack = [
    parsed.title,
    parsed.priceText,
    parsed.statusText,
    parsed.id,
    card.textContent ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(query);
}
