import type {
  FbMarketplaceContentAction,
  FbMarketplaceContentResponse,
} from '../../shared/fb-marketplace';

export async function executeFbMarketplaceAction(
  action: FbMarketplaceContentAction,
): Promise<FbMarketplaceContentResponse> {
  return {
    ok: false,
    error: `Facebook Marketplace content handler "${action.kind}" is not implemented yet.`,
  };
}
