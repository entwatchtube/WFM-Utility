/* ============================================================
   WFM Utility — Trade Flip target list
   Tradable Prime Warframe sets only. This is a static, manually
   maintained list (confirmed against a live roster check as of
   Aug 2026) — new Primes release every 1–2 months, so add new
   slugs here as they come out. Excalibur Prime is intentionally
   excluded: founder-exclusive, not tradable.
   Slugs follow warframe.market's url_name convention: lowercase,
   underscores, ending in _set for the full set listing.
   Editable at runtime too, via Settings → Trade Flip → manage list
   (stored in chrome.storage under 'wfmuTradeFlipList', which
   overrides this default on first load only).
   ============================================================ */
(function (global) {
  'use strict';
  const DEFAULT_PRIME_WARFRAME_SETS = [
    'ash_prime_set', 'atlas_prime_set', 'banshee_prime_set', 'baruuk_prime_set',
    'caliban_prime_set', 'chroma_prime_set', 'ember_prime_set', 'equinox_prime_set',
    'frost_prime_set', 'gara_prime_set', 'garuda_prime_set', 'gauss_prime_set',
    'grendel_prime_set', 'gyre_prime_set', 'harrow_prime_set', 'hildryn_prime_set',
    'hydroid_prime_set', 'inaros_prime_set', 'ivara_prime_set', 'khora_prime_set',
    'lavos_prime_set', 'limbo_prime_set', 'loki_prime_set', 'mag_prime_set',
    'mesa_prime_set', 'mirage_prime_set', 'nekros_prime_set', 'nezha_prime_set',
    'nidus_prime_set', 'nova_prime_set', 'nyx_prime_set', 'oberon_prime_set',
    'octavia_prime_set', 'protea_prime_set', 'revenant_prime_set', 'rhino_prime_set',
    'saryn_prime_set', 'sevagoth_prime_set', 'styanax_prime_set', 'titania_prime_set',
    'trinity_prime_set', 'valkyr_prime_set', 'vauban_prime_set', 'volt_prime_set',
    'voruna_prime_set', 'wisp_prime_set', 'wukong_prime_set', 'xaku_prime_set',
    'yareli_prime_set', 'zephyr_prime_set',
  ];
  global.WFMU_PRIME_LIST = { DEFAULT_PRIME_WARFRAME_SETS };
})(typeof window !== 'undefined' ? window : globalThis);
