import { SKIN_STORE_CATALOG, CONTINUE_STORE_VERSION } from '../src/data/skinProducts.js';
import { REVIVE_PRODUCT } from '../src/commerce/ReviveCommerce.js';

// Local output only. Register via owner-only PUT /commerce/{service_id}/catalog
// AFTER the consumable backend is deployed; never replace the skin products.
console.log(JSON.stringify({ version: CONTINUE_STORE_VERSION, products: [...SKIN_STORE_CATALOG.products, REVIVE_PRODUCT] }, null, 2));
