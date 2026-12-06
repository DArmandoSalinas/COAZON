// Site configuration. Change a value here, then run `node web/tools/build.mjs`.

export const SITE = 'https://coazon.app';

// App Store launch switch.
// null  -> "Coming soon to the App Store" state: no store links, no apple-itunes-app banner.
// '6793733329' -> real App Store links, Smart App Banner, official badges, and installUrl in JSON-LD.
// Flip this only after the app is live in the App Store.
export const APP_STORE_ID = null;

// Storefront per page language (launch scope: Mexico and the United States).
export const STOREFRONT = { es: 'mx', en: 'us' };

// Copyright line, as in the App Store listing (mobile/store.config.js).
export const COPYRIGHT = '2026 Diego Armando Salinas Lugo';

export const CONTACT_EMAIL = 'privacy@coazon.app';
