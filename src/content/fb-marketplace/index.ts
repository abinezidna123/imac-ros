import type {
  FbMarketplaceContentAction,
  FbMarketplaceContentResponse,
} from '../../shared/fb-marketplace';
import {
  dataUrlToFile,
  fillMarketplaceCreateForm,
  parseLocationOption,
  searchMarketplaceLocations,
  uploadMarketplacePhotos,
} from './dom-poster';
import {
  capturePublishedListingLink,
  findListingCards,
  findRenewDialogButtons,
  parseListingCard,
  runBulkRenewOrRelist,
  runRenewNextDialogListing,
  runSingleListingUpdate,
  scanSellingListings,
} from './dom-updater';
import { checkFbMarketplacePageGuard, type GuardLocation } from './guard';

export * from './locators';
export {
  checkFbMarketplacePageGuard,
  type GuardLocation,
  dataUrlToFile,
  uploadMarketplacePhotos,
  fillMarketplaceCreateForm,
  parseLocationOption,
  searchMarketplaceLocations,
  findListingCards,
  findRenewDialogButtons,
  parseListingCard,
  scanSellingListings,
  runBulkRenewOrRelist,
  runRenewNextDialogListing,
  runSingleListingUpdate,
  capturePublishedListingLink,
};

export async function executeFbMarketplaceAction(
  action: FbMarketplaceContentAction,
  doc: Document = document,
  loc: GuardLocation = doc.defaultView?.location ?? window.location,
): Promise<FbMarketplaceContentResponse> {
  try {
    switch (action.kind) {
      case 'CHECK_PAGE_GUARD': {
        const guard = checkFbMarketplacePageGuard(doc, loc);
        return { ok: true, guard };
      }

      case 'UPLOAD_PHOTOS': {
        return await uploadMarketplacePhotos(action.photos, doc);
      }

      case 'FILL_CREATE_FORM': {
        return await fillMarketplaceCreateForm(action, doc);
      }

      case 'SCAN_SELLING_LISTINGS': {
        return await scanSellingListings(action, doc);
      }

      case 'RENEW_OR_RELIST_LISTINGS': {
        return await runBulkRenewOrRelist(action, doc);
      }

      case 'UPDATE_SINGLE_LISTING': {
        return await runSingleListingUpdate(action, doc);
      }

      case 'RENEW_NEXT_DIALOG_LISTING': {
        return await runRenewNextDialogListing(action, doc);
      }

      case 'CAPTURE_PUBLISHED_LINK': {
        return await capturePublishedListingLink(action, doc);
      }

      case 'SEARCH_LOCATIONS': {
        return await searchMarketplaceLocations(action, doc);
      }

      default: {
        const unhandled: never = action;
        return {
          ok: false,
          error: `Unsupported Facebook Marketplace action: ${String(
            (unhandled as { kind?: unknown })?.kind ?? 'unknown',
          )}`,
        };
      }
    }
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
