import type {
  FbDetectedListing,
  FbListingUpdateTask,
  FbMarketplaceContentAction,
  FbMarketplaceContentResponse,
  FbUpdateActionType,
} from '../../shared/fb-marketplace';
import { getWindowForDoc, performMouseClick } from '../dom-actions';
import { highlightElement } from '../highlight';
import {
  cardMatchesFilter,
  extractItemIdFromHref,
  findListingCards,
  parseListingCard,
} from './listing-cards';
import {
  ACTION_LABELS,
  FIELD_LABELS,
  findButtonOrMenuItemByLabels,
  findFieldByLabels,
  isElementVisible,
  setReactTextValue,
  sleepJitter,
} from './locators';

export { findListingCards, parseListingCard };

export type ScanSellingAction = Extract<
  FbMarketplaceContentAction,
  { kind: 'SCAN_SELLING_LISTINGS' }
>;
export type BulkRenewOrRelistAction = Extract<
  FbMarketplaceContentAction,
  { kind: 'RENEW_OR_RELIST_LISTINGS' }
>;
export type SingleListingUpdateAction = Extract<
  FbMarketplaceContentAction,
  { kind: 'UPDATE_SINGLE_LISTING' }
>;

export async function scanSellingListings(
  action: ScanSellingAction,
  doc: Document = document,
): Promise<FbMarketplaceContentResponse> {
  const maxScrolls = Math.max(0, action.maxScrolls ?? 0);
  const win = getWindowForDoc(doc);

  let previousCount = findListingCards(doc).length;
  for (let i = 0; i < maxScrolls; i += 1) {
    try {
      if (typeof win.scrollTo === 'function') {
        win.scrollTo(0, doc.body?.scrollHeight ?? 0);
      }
    } catch {
      // JSDOM may not implement window.scrollTo.
    }
    await sleepJitter(120, 220);
    const currentCount = findListingCards(doc).length;
    if (currentCount <= previousCount) {
      break;
    }
    previousCount = currentCount;
  }

  const cards = findListingCards(doc);
  const listings: FbDetectedListing[] = [];
  cards.forEach((card, index) => {
    const parsed = parseListingCard(card, index);
    if (cardMatchesFilter(card, parsed, action.filterQuery)) {
      listings.push(parsed);
    }
  });

  return {
    ok: true,
    listings,
  };
}

interface LocatedCardAction {
  button: HTMLElement;
  openedMenu: boolean;
  moreBtn?: HTMLElement;
}

function closeOpenMenu(doc: Document, moreBtn?: HTMLElement): void {
  const win = getWindowForDoc(doc);
  const WinKeyboardEvent = win.KeyboardEvent ?? KeyboardEvent;
  const escapeTarget = doc.activeElement ?? moreBtn ?? doc.body;
  if (escapeTarget) {
    escapeTarget.dispatchEvent(
      new WinKeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        bubbles: true,
        cancelable: true,
      }),
    );
  }
}

async function findActionInCardOrMenu(
  doc: Document,
  card: HTMLElement,
  actionLabels: readonly string[],
  delayMs: number,
): Promise<LocatedCardAction | null> {
  const directBtn = findButtonOrMenuItemByLabels(card, actionLabels, {
    onlyEnabled: true,
  });
  if (directBtn) {
    return { button: directBtn, openedMenu: false };
  }

  const moreBtn = findButtonOrMenuItemByLabels(card, ACTION_LABELS.moreMenu, {
    onlyEnabled: true,
  });
  if (!moreBtn) {
    return null;
  }

  highlightElement(moreBtn, 'replay', 400);
  performMouseClick(moreBtn);

  const findInOpenMenu = (): HTMLElement | null => {
    const controlledId =
      moreBtn.getAttribute('aria-controls') || moreBtn.getAttribute('aria-owns');
    if (controlledId) {
      const controlled = doc.getElementById(controlledId);
      if (controlled && isElementVisible(controlled)) {
        const hit = findButtonOrMenuItemByLabels(controlled, actionLabels, {
          onlyEnabled: true,
        });
        if (hit) {
          return hit;
        }
      }
    }

    const inCard = findButtonOrMenuItemByLabels(card, actionLabels, {
      onlyEnabled: true,
    });
    if (inCard) {
      return inCard;
    }

    const menus = Array.from(
      doc.querySelectorAll<HTMLElement>(
        '[role="menu"], [role="dialog"], [role="listbox"]',
      ),
    ).filter((menu) => isElementVisible(menu));
    for (let i = menus.length - 1; i >= 0; i -= 1) {
      const hit = findButtonOrMenuItemByLabels(menus[i], actionLabels, {
        onlyEnabled: true,
      });
      if (hit) {
        return hit;
      }
    }

    return null;
  };

  let menuButton = findInOpenMenu();
  if (!menuButton) {
    await Promise.resolve();
    menuButton = findInOpenMenu();
  }

  const deadline = delayMs > 0 ? Date.now() + Math.min(delayMs, 350) : 0;
  while (!menuButton && delayMs > 0 && Date.now() < deadline) {
    await sleepJitter(30, 50);
    menuButton = findInOpenMenu();
  }

  if (!menuButton) {
    closeOpenMenu(doc, moreBtn);
    return null;
  }

  return {
    button: menuButton,
    openedMenu: true,
    moreBtn,
  };
}

async function confirmDialogIfPresent(
  doc: Document,
  delayMs: number,
  extraConfirmLabels: readonly string[] = [],
): Promise<boolean> {
  const confirmLabels = [...extraConfirmLabels, ...ACTION_LABELS.confirm];

  const findConfirmButton = (): HTMLElement | null => {
    const dialogs = Array.from(
      doc.querySelectorAll<HTMLElement>(
        '[role="dialog"], [role="alertdialog"], dialog[open]',
      ),
    ).filter((dialog) => isElementVisible(dialog));

    for (let i = dialogs.length - 1; i >= 0; i -= 1) {
      const btn = findButtonOrMenuItemByLabels(dialogs[i], confirmLabels, {
        onlyEnabled: true,
      });
      if (btn) {
        return btn;
      }
    }
    return null;
  };

  let confirmBtn = findConfirmButton();
  if (!confirmBtn) {
    await Promise.resolve();
    confirmBtn = findConfirmButton();
  }

  const deadline = delayMs > 0 ? Date.now() + Math.min(delayMs, 350) : 0;
  while (!confirmBtn && delayMs > 0 && Date.now() < deadline) {
    await sleepJitter(30, 50);
    confirmBtn = findConfirmButton();
  }

  if (!confirmBtn) {
    return false;
  }

  highlightElement(confirmBtn, 'replay', 450);
  performMouseClick(confirmBtn);
  return true;
}

export async function runBulkRenewOrRelist(
  action: BulkRenewOrRelistAction,
  doc: Document = document,
): Promise<FbMarketplaceContentResponse> {
  const { mode, filterQuery, maxCount, dryRun, minDelayMs, maxDelayMs } = action;
  const pace = (): Promise<void> => sleepJitter(minDelayMs, maxDelayMs);
  const optionDelay = maxDelayMs > 0 ? Math.min(maxDelayMs, 350) : 0;
  const targetLabels =
    mode === 'RENEW' ? ACTION_LABELS.renew : ACTION_LABELS.deleteAndRelist;

  const cards = findListingCards(doc);
  const processedTitles: string[] = [];
  let processedCount = 0;
  const limit = Math.max(0, maxCount);

  for (let i = 0; i < cards.length && processedCount < limit; i += 1) {
    const card = cards[i];
    const parsed = parseListingCard(card, i);
    if (!cardMatchesFilter(card, parsed, filterQuery)) {
      continue;
    }

    const located = await findActionInCardOrMenu(
      doc,
      card,
      targetLabels,
      optionDelay,
    );
    if (!located) {
      continue;
    }

    if (dryRun) {
      highlightElement(card, 'replay', 500);
      highlightElement(located.button, 'replay', 500);
      if (located.openedMenu) {
        closeOpenMenu(doc, located.moreBtn);
      }
      processedCount += 1;
      processedTitles.push(parsed.title);
      await pace();
      continue;
    }

    highlightElement(located.button, 'replay', 500);
    performMouseClick(located.button);
    await confirmDialogIfPresent(doc, optionDelay, targetLabels);
    processedCount += 1;
    processedTitles.push(parsed.title);
    await pace();
  }

  return {
    ok: true,
    processedCount,
    processedTitles,
    outcome: dryRun ? 'review_ready' : 'updated',
  };
}

function findMatchingListingCard(
  doc: Document,
  task: FbListingUpdateTask,
): { card: HTMLElement; parsed: FbDetectedListing } | null {
  const cards = findListingCards(doc);
  const targetItemId = extractItemIdFromHref(task.listingUrl);

  if (targetItemId) {
    for (let i = 0; i < cards.length; i += 1) {
      const parsed = parseListingCard(cards[i], i);
      if (parsed.id === targetItemId) {
        return { card: cards[i], parsed };
      }
    }
  }

  const query = task.matchQuery.trim().toLowerCase();
  if (!query) {
    return null;
  }

  for (let i = 0; i < cards.length; i += 1) {
    const parsed = parseListingCard(cards[i], i);
    if (parsed.title.toLowerCase().includes(query)) {
      return { card: cards[i], parsed };
    }
  }

  for (let i = 0; i < cards.length; i += 1) {
    const parsed = parseListingCard(cards[i], i);
    if (cardMatchesFilter(cards[i], parsed, task.matchQuery)) {
      return { card: cards[i], parsed };
    }
  }

  return null;
}

function getActionLabelsForUpdateType(
  actionType: Exclude<FbUpdateActionType, 'EDIT'>,
): readonly string[] {
  switch (actionType) {
    case 'RENEW':
      return ACTION_LABELS.renew;
    case 'DELETE_AND_RELIST':
      return ACTION_LABELS.deleteAndRelist;
    case 'MARK_SOLD':
      return ACTION_LABELS.markSold;
    case 'MARK_AVAILABLE':
      return ACTION_LABELS.markAvailable;
  }
}

function hasEditableListingField(container: Element): boolean {
  return Boolean(
    findFieldByLabels(container, FIELD_LABELS.title) ||
      findFieldByLabels(container, FIELD_LABELS.price) ||
      findFieldByLabels(container, FIELD_LABELS.description),
  );
}

function resolveEditFormRoot(doc: Document): Document | Element {
  const openDialogs = Array.from(
    doc.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open]'),
  ).filter((dialog) => isElementVisible(dialog));

  for (let i = openDialogs.length - 1; i >= 0; i -= 1) {
    if (hasEditableListingField(openDialogs[i])) {
      return openDialogs[i];
    }
  }

  const inlineForms = Array.from(
    doc.querySelectorAll<HTMLElement>('form, [data-testid*="edit" i]'),
  ).filter((form) => isElementVisible(form));

  for (let i = inlineForms.length - 1; i >= 0; i -= 1) {
    if (hasEditableListingField(inlineForms[i])) {
      return inlineForms[i];
    }
  }

  return doc;
}

export async function runSingleListingUpdate(
  action: SingleListingUpdateAction,
  doc: Document = document,
): Promise<FbMarketplaceContentResponse> {
  const { task, dryRun, minDelayMs, maxDelayMs } = action;
  const pace = (): Promise<void> => sleepJitter(minDelayMs, maxDelayMs);
  const optionDelay = maxDelayMs > 0 ? Math.min(maxDelayMs, 350) : 0;

  if (task.action === 'EDIT') {
    const matched = findMatchingListingCard(doc, task);
    let matchedTitle = matched?.parsed.title || task.matchQuery;

    if (matched) {
      const editAction = await findActionInCardOrMenu(
        doc,
        matched.card,
        ACTION_LABELS.editListing,
        optionDelay,
      );
      if (!editAction) {
        return {
          ok: false,
          error: `Tombol Edit listing tidak ditemukan untuk "${matchedTitle}".`,
        };
      }
      highlightElement(editAction.button, 'replay', 450);
      performMouseClick(editAction.button);
      await Promise.resolve();
      await pace();
    }

    const formRoot = resolveEditFormRoot(doc);
    let updatedFields = 0;

    if (task.newTitle !== undefined && task.newTitle.trim() !== '') {
      const titleEl = findFieldByLabels(formRoot, FIELD_LABELS.title);
      if (titleEl) {
        highlightElement(titleEl, 'replay', 450);
        setReactTextValue(titleEl, task.newTitle);
        matchedTitle = task.newTitle;
        updatedFields += 1;
        await pace();
      }
    }

    if (task.newPrice !== undefined && task.newPrice.trim() !== '') {
      const priceEl = findFieldByLabels(formRoot, FIELD_LABELS.price);
      if (priceEl) {
        const cleanPrice =
          task.newPrice.replace(/[^\d]/g, '') || task.newPrice.trim();
        highlightElement(priceEl, 'replay', 450);
        setReactTextValue(priceEl, cleanPrice);
        updatedFields += 1;
        await pace();
      }
    }

    if (task.newDescription !== undefined) {
      const descEl = findFieldByLabels(formRoot, FIELD_LABELS.description);
      if (descEl) {
        highlightElement(descEl, 'replay', 450);
        setReactTextValue(descEl, task.newDescription);
        updatedFields += 1;
        await pace();
      }
    }

    const wantsAnyField =
      (task.newTitle !== undefined && task.newTitle.trim() !== '') ||
      (task.newPrice !== undefined && task.newPrice.trim() !== '') ||
      task.newDescription !== undefined;

    if (wantsAnyField && updatedFields === 0) {
      return {
        ok: false,
        error: `Form edit listing tidak ditemukan untuk "${task.matchQuery}".`,
      };
    }

    const updateBtn =
      findButtonOrMenuItemByLabels(formRoot, ACTION_LABELS.update, {
        onlyEnabled: true,
      }) ??
      findButtonOrMenuItemByLabels(doc, ACTION_LABELS.update, {
        onlyEnabled: true,
      });

    if (dryRun) {
      if (updateBtn) {
        highlightElement(updateBtn, 'replay', 500);
      }
      return {
        ok: true,
        processedCount: 1,
        processedTitles: [matchedTitle],
        outcome: 'review_ready',
      };
    }

    if (!updateBtn) {
      return {
        ok: false,
        error: 'Tombol Update/Perbarui tidak ditemukan atau masih nonaktif.',
      };
    }

    highlightElement(updateBtn, 'replay', 500);
    performMouseClick(updateBtn);
    await pace();

    return {
      ok: true,
      processedCount: 1,
      processedTitles: [matchedTitle],
      outcome: 'updated',
    };
  }

  const matched = findMatchingListingCard(doc, task);
  if (!matched) {
    return {
      ok: false,
      error: `Listing "${task.matchQuery}" tidak ditemukan di halaman.`,
    };
  }

  const targetLabels = getActionLabelsForUpdateType(task.action);
  const located = await findActionInCardOrMenu(
    doc,
    matched.card,
    targetLabels,
    optionDelay,
  );
  if (!located) {
    return {
      ok: false,
      error: `Tombol aksi "${task.action}" tidak ditemukan untuk "${matched.parsed.title}".`,
    };
  }

  if (dryRun) {
    highlightElement(matched.card, 'replay', 500);
    highlightElement(located.button, 'replay', 500);
    if (located.openedMenu) {
      closeOpenMenu(doc, located.moreBtn);
    }
    return {
      ok: true,
      processedCount: 1,
      processedTitles: [matched.parsed.title],
      outcome: 'review_ready',
    };
  }

  highlightElement(located.button, 'replay', 500);
  performMouseClick(located.button);
  await confirmDialogIfPresent(doc, optionDelay, targetLabels);
  await pace();

  return {
    ok: true,
    processedCount: 1,
    processedTitles: [matched.parsed.title],
    outcome: 'updated',
  };
}
