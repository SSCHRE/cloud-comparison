const STATUS_LABEL = {
  yes: "Yes",
  partial: "Partial",
  no: "No",
};

const STATUS_SCORE = {
  yes: 2,
  partial: 1,
  no: 0,
};

const AVATAR_PALETTES = [
  ["#d6ff4b", "#9ad4ff"],
  ["#ffc857", "#d6ff4b"],
  ["#7dffb3", "#9ad4ff"],
  ["#ff8fab", "#ffc857"],
  ["#b8a1ff", "#7dffb3"],
  ["#9ad4ff", "#ffc857"],
];

const BANDWIDTH_LABEL_TIP =
  "Bandwidth is how much data you can upload/download. Hover a value for what the short label means.";

const FILE_LIMIT_LABEL_TIP =
  "Maximum size allowed for a single file upload (where the provider documents one).";

const BANDWIDTH_TIPS = {
  Unlimited: "No stated monthly upload/download traffic cap for normal personal use.",
  "Plan traffic cap":
    "Transfer/download allowance is capped by your plan tier (often resets monthly).",
  "Plan-based":
    "Limits depend on which subscription you buy — check that provider’s pricing for exact traffic amounts.",
  "Fair use / plan":
    "Usually generous for normal use, but the provider may throttle or restrict heavy/abusive traffic.",
  "Fair use":
    "No hard published cap, but excessive or commercial-scale use may be slowed or limited.",
  "Egress priced":
    "Storage itself may be cheap; you mainly pay when downloading data out of the cloud (egress).",
  "Transfer quota":
    "A separate transfer allowance (often similar to your storage size) that refills on a schedule.",
  "Host-dependent":
    "Limits come from your own server/VPS host, not a fixed consumer SaaS plan.",
  "Upload ~750 GB/day":
    "Uploads are generally open, but Google may temporarily restrict after roughly 750 GB uploaded in a day.",
  "No egress fees*":
    "Marketed as free outbound transfer with fair-use conditions — confirm current Wasabi terms.",
  "Plan egress":
    "Outbound download traffic is included up to plan amounts; beyond that it may cost extra.",
  "Included traffic":
    "Your hosting plan includes a traffic allotment; going over may mean charges or throttling.",
  "Capped on free":
    "Free accounts have tighter download/traffic limits than paid plans.",
};

const state = {
  data: null,
  search: "",
  requiredFeatures: new Set(),
  regions: new Set(),
  strictYes: false,
  freeTierOnly: false,
  hideNotRecommended: false,
  showUnavailableSizes: false,
  filtersOpen: false,
  expandedPricing: new Set(), // provider ids showing all their plans
  storageMin: null, // GB; null = no lower bound
  storageMax: null, // GB; null = no upper bound
  showPricing: false,
  currency: "ORIGINAL",
  needGb: null,
  onlyDifferences: false,
  sort: "name-asc",
  view: "browse",
  shortlist: new Set(),
  drawerProviderId: null,
};

const NEED_SIZES = [50, 100, 200, 500, 1024, 2048, 3072, 5120, 10240, 20480, 51200];
const DEFAULT_NEED_GB = 1024;
const COMPARE_NEED_GB = 2048;
const COMPARE_FIT_COLUMNS = 6;
const SELF_HOSTED_GB = 9999;
const ONE_TIME_RANK = 1e9;
const NO_PLAN_RANK = Number.MAX_VALUE;
const SMALL_FILE_LIMIT_GB = 5;

function defaultFilters() {
  return {
    search: "",
    requiredFeatures: new Set(),
    regions: new Set(),
    strictYes: false,
    freeTierOnly: false,
    hideNotRecommended: false,
    showUnavailableSizes: false,
    storageMin: null,
    storageMax: null,
    showPricing: false,
    needGb: null,
    sort: "name-asc",
  };
}

const PRESETS = [
  {
    id: "cheap",
    label: "Cheapest 2 TB",
    tip: "Every provider's cheapest plan with at least 2 TB, lowest price first.",
    filters: () => ({ needGb: 2048, showPricing: true, sort: "price" }),
  },
  {
    id: "private",
    label: "Private by default",
    tip: "Full end-to-end encryption, so the provider can't read your files.",
    filters: () => ({ requiredFeatures: new Set(["e2ee"]), sort: "score-desc" }),
  },
  {
    id: "free",
    label: "Biggest free plan",
    tip: "Providers with a free plan, most storage first.",
    filters: () => ({ freeTierOnly: true, sort: "free-desc" }),
  },
  {
    id: "photos",
    label: "Phone photo backup",
    tip: "Mobile apps with automatic camera upload, priced for 200 GB.",
    filters: () => ({
      requiredFeatures: new Set(["camera_backup", "mobile_apps"]),
      needGb: 200,
      showPricing: true,
      sort: "price",
    }),
  },
  {
    id: "once",
    label: "Pay once",
    tip: "Providers that sell lifetime plans.",
    filters: () => ({ requiredFeatures: new Set(["lifetime_deals"]), sort: "score-desc" }),
  },
  {
    id: "power",
    label: "rclone + WebDAV",
    tip: "Works with both, for mounts, scripts and a NAS.",
    filters: () => ({ requiredFeatures: new Set(["rclone", "webdav"]), sort: "score-desc" }),
  },
  {
    id: "eu",
    label: "Based in the EU",
    tip: "Providers in the EU region.",
    filters: () => ({ regions: new Set(["EU"]) }),
  },
];

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Plain text for tips/search: strip note markup. */
function stripRichNote(value) {
  return String(value ?? "")
    .replace(/<a\s[^>]*>([\s\S]*?)<\/a>/gi, "$1")
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)\s]+\)/g, "$1")
    .replace(/<\/?(?:b|strong|em|i|br)\s*\/?>/gi, " ")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function safeNoteLink(url, labelHtml) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return `<a href="${escapeHtml(parsed.href)}" target="_blank" rel="noopener noreferrer">${labelHtml}</a>`;
  } catch {
    return null;
  }
}

/**
 * Safe rich text for important notes.
 * Supports: <b>, <strong>, <em>, <i>, <br>, <a href="https://...">,
 * **bold**, [label](https://...), and newlines.
 */
function formatRichNote(value) {
  let html = escapeHtml(value);
  html = html
    .replace(/&lt;br\s*\/?&gt;/gi, "<br>")
    .replace(/&lt;(\/?)(b|strong|em|i)&gt;/gi, "<$1$2>")
    .replace(
      /&lt;a\s+href=&quot;(https?:\/\/[^&]+?)&quot;&gt;([\s\S]*?)&lt;\/a&gt;/gi,
      (match, url, label) => safeNoteLink(url, label) || match
    )
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (match, label, url) => {
      return safeNoteLink(url, label) || match;
    })
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br>");
  return html;
}

const UI_ICONS = {
  plus: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 5a1 1 0 0 1 1 1v5h5a1 1 0 1 1 0 2h-5v5a1 1 0 1 1-2 0v-5H6a1 1 0 1 1 0-2h5V6a1 1 0 0 1 1-1z"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M9.8 16.6a1 1 0 0 1-.7-.3l-3.2-3.2a1 1 0 1 1 1.4-1.4l2.5 2.5 6.1-6.1a1 1 0 1 1 1.4 1.4l-6.8 6.8a1 1 0 0 1-.7.3z"/></svg>`,
  info: `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zm0 3.2a1.15 1.15 0 1 1 0 2.3 1.15 1.15 0 0 1 0-2.3zM11 11h2v6h-2v-6z"/></svg>`,
};

function initials(name) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function avatarStyle(id) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const [a, b] = AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
  return `--avatar-a:${a};--avatar-b:${b}`;
}

function providerIconSrc(provider) {
  return provider.icon || `icons/${provider.id}.png`;
}

function providerAvatar(provider) {
  const src = providerIconSrc(provider);
  return `
    <div class="avatar" style="${avatarStyle(provider.id)}" aria-hidden="true">
      <img
        class="avatar-img"
        src="${escapeHtml(src)}"
        alt=""
        loading="lazy"
        decoding="async"
        onerror="this.closest('.avatar').classList.add('is-fallback')"
      />
      <span class="avatar-fallback">${escapeHtml(initials(provider.name))}</span>
    </div>
  `;
}

function parseFreeGb(value) {
  if (!value) return -1;
  const normalized = value.toLowerCase();
  if (normalized.includes("self-hosted")) return SELF_HOSTED_GB;
  if (normalized.includes("none") || normalized.includes("n/a")) return 0;
  const match = normalized.match(/([\d.]+)\s*(tb|gb|mb)/);
  if (!match) return -1;
  const amount = Number(match[1]);
  const unit = match[2];
  if (unit === "tb") return amount * 1024;
  if (unit === "mb") return amount / 1024;
  return amount;
}

function formatPriceDisplay(raw) {
  if (raw == null) return "—";
  const text = String(raw).trim();
  if (!text) return "—";
  if (/[€$£]|usd|eur|gbp|free|premium|n\/a|host|varies|bundle/i.test(text)) {
    return text;
  }
  // Plain number (optional ~) → default to euro
  const match = text.match(/^(~)?(\d+(?:[.,]\d+)?)$/);
  if (match) {
    const approx = match[1] || "";
    const amount = match[2].replace(",", ".");
    return `${approx}€${amount}`;
  }
  return text;
}

/* ——— Currency ———
 * Each price keeps its provider's own currency in providers.json:
 * plain numbers or "€" are EUR, "$" is USD, "CHF"/"NOK"/"£" are what they say.
 * We convert to the selected currency for display and to EUR for sorting.
 */
const CURRENCIES = {
  EUR: { symbol: "€" },
  USD: { symbol: "$" },
  CAD: { symbol: "CA$" },
  AUD: { symbol: "A$" },
};

const RATES_CACHE_KEY = "cloud-comparison:rates:v1";
const RATES_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/** Units per 1 EUR. Seeded from providers.json, then replaced by live ECB rates. */
const fx = { rates: { EUR: 1 }, date: null, live: false };

function parsePrice(raw) {
  if (raw == null) return null;
  let text = String(raw).trim();
  if (!text) return null;
  const approx = text.startsWith("~");
  if (approx) text = text.slice(1).trim();

  let currency = "EUR";
  if (/chf/i.test(text)) currency = "CHF";
  else if (/nok|\bkr\b/i.test(text)) currency = "NOK";
  else if (/ca\$|cad/i.test(text)) currency = "CAD";
  else if (/a\$|aud/i.test(text)) currency = "AUD";
  else if (/\$|usd/i.test(text)) currency = "USD";
  else if (/£|gbp/i.test(text)) currency = "GBP";

  const match = text.replace(/,(\d{2})\b/, ".$1").match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const oneTime = /one-time|lifetime|once/i.test(text);
  return { amount: Number(match[1]), currency, approx, oneTime };
}

function convertAmount(amount, from, to) {
  const fromRate = fx.rates[from];
  const toRate = fx.rates[to];
  if (!fromRate || !toRate) return null;
  return (amount / fromRate) * toRate;
}

function moneyLabel(amount, currency) {
  const known = CURRENCIES[currency];
  const value = amount.toFixed(2);
  if (known) return `${known.symbol}${value}`;
  if (currency === "GBP") return `£${value}`;
  return `${currency} ${value}`;
}

/** Display text plus a tooltip naming the original price when we converted it. */
function priceView(raw) {
  if (state.currency === "ORIGINAL") return { text: formatPriceDisplay(raw), tip: "" };
  const parsed = parsePrice(raw);
  if (!parsed) return { text: formatPriceDisplay(raw), tip: "" };
  const target = state.currency;
  const converted = convertAmount(parsed.amount, parsed.currency, target);
  if (converted == null) return { text: formatPriceDisplay(raw), tip: "" };

  const isConverted = parsed.currency !== target;
  const approx = parsed.approx || isConverted;
  const suffix = parsed.oneTime ? " one-time" : "";
  const text = `${approx ? "~" : ""}${moneyLabel(converted, target)}${suffix}`;
  if (!isConverted) return { text, tip: "" };

  const original = `${parsed.approx ? "~" : ""}${moneyLabel(parsed.amount, parsed.currency)}${suffix}`;
  const source = fx.live ? "live ECB rate" : "saved ECB rate";
  const tip = `Provider price: ${original} (${parsed.currency}). Converted with the ${source}${
    fx.date ? ` from ${fx.date}` : ""
  }.`;
  return { text, tip };
}

function priceHtml(raw) {
  const { text, tip } = priceView(raw);
  const label = escapeHtml(text).replace(/ one-time$/, '<small class="price-suffix"> one-time</small>');
  if (!tip) return `<span class="value">${label}</span>`;
  return `<span class="value has-tip" tabindex="0" data-tip="${escapeHtml(tip)}">${label}</span>`;
}

function planPriceRank(raw) {
  const parsed = parsePrice(raw);
  if (!parsed) return NO_PLAN_RANK;
  const eur = convertAmount(parsed.amount, parsed.currency, "EUR") ?? parsed.amount;
  return parsed.oneTime ? ONE_TIME_RANK + eur : eur;
}

function terabytes(gb) {
  return gb >= 1024 ? gb / 1024 : gb / 1000;
}

function scalePrice(raw, factor) {
  return String(raw).replace(/\d+(?:\.\d+)?/, (amount) => (Number(amount) * factor).toFixed(2));
}

function planForSize(provider, needGb) {
  const freeGb = parseFreeGb(provider.free_storage);
  if (freeGb >= needGb && freeGb < SELF_HOSTED_GB) {
    return { kind: "free", gb: freeGb, raw: "", rank: 0 };
  }
  if (provider.pay_per_tb) {
    const billedGb = Math.max(needGb, provider.pay_minimum_gb ?? 0);
    const raw = scalePrice(provider.pay_per_tb, terabytes(billedGb));
    return { kind: "usage", gb: billedGb, raw, rank: planPriceRank(raw) };
  }
  const plans = pricingTiers([provider], { withDefaults: false })
    .filter((tier) => tier.gb >= needGb)
    .map((tier) => {
      const raw = getPricingValue(provider, tier.id);
      return { kind: "plan", gb: tier.gb, label: tier.label, raw, rank: planPriceRank(raw) };
    })
    .sort((a, b) => a.rank - b.rank || b.gb - a.gb);
  return plans[0] ?? null;
}

function planRank(provider, needGb) {
  return planForSize(provider, needGb)?.rank ?? NO_PLAN_RANK;
}

function seedRates() {
  const saved = state.data?.meta?.currency;
  if (saved?.rates) {
    fx.rates = { ...saved.rates, EUR: 1 };
    fx.date = saved.ratesDate || null;
  }
  try {
    const cached = JSON.parse(localStorage.getItem(RATES_CACHE_KEY));
    if (cached?.rates && Date.now() - cached.fetchedAt < RATES_MAX_AGE_MS) {
      fx.rates = { ...fx.rates, ...cached.rates, EUR: 1 };
      fx.date = cached.date;
      fx.live = true;
      return true;
    }
  } catch {
    // No usable cache; the saved rates still work.
  }
  return false;
}

/** Fetch today's ECB rates; on any failure the saved rates stay in use. */
async function loadLiveRates() {
  const symbols = ["USD", "CAD", "AUD", "CHF", "NOK", "GBP"].join(",");
  try {
    const response = await fetch(`https://api.frankfurter.dev/v1/latest?base=EUR&symbols=${symbols}`);
    if (!response.ok) return;
    const data = await response.json();
    if (!data?.rates) return;
    fx.rates = { ...fx.rates, ...data.rates, EUR: 1 };
    fx.date = data.date || fx.date;
    fx.live = true;
    try {
      localStorage.setItem(
        RATES_CACHE_KEY,
        JSON.stringify({ rates: data.rates, date: fx.date, fetchedAt: Date.now() })
      );
    } catch {
      // Storage unavailable; we'll just fetch again next visit.
    }
    if (state.showPricing || state.view === "compare") render();
  } catch {
    // Offline or blocked: keep the saved rates.
  }
}

function normalizePricingKey(key) {
  return String(key).trim().toLowerCase().replace(/\s+/g, "");
}

function parsePricingKey(key) {
  const normalized = normalizePricingKey(key);
  if (normalized === "unlimited") {
    return { id: "unlimited", label: "Unlimited", gb: Number.POSITIVE_INFINITY, amount: Infinity, unit: "" };
  }
  const match = normalized.match(/^(\d+(?:\.\d+)?)(gb|tb)$/);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2];
  const gb = unit === "tb" ? amount * 1024 : amount;
  const nice = Number.isInteger(amount) ? String(amount) : String(amount);
  const label = `${nice} ${unit.toUpperCase()}`;
  return { id: `${nice}${unit}`, label, gb, amount, unit };
}

function getPricingValue(provider, tierId) {
  const pricing = provider.pricing || {};
  if (pricing[tierId] != null && String(pricing[tierId]).trim() !== "") {
    return pricing[tierId];
  }
  const wanted = normalizePricingKey(tierId);
  const wantedParsed = parsePricingKey(tierId);
  for (const [key, value] of Object.entries(pricing)) {
    if (value == null || String(value).trim() === "") continue;
    if (normalizePricingKey(key) === wanted) return value;
    const parsed = parsePricingKey(key);
    if (parsed && wantedParsed && parsed.gb === wantedParsed.gb) return value;
  }
  return "";
}

function hasFreeTier(provider) {
  const gb = parseFreeGb(provider.free_storage);
  return gb > 0 || /self-hosted/i.test(provider.free_storage);
}

function getStatus(provider, featureId) {
  return provider.features?.[featureId]?.status ?? "no";
}

function getNote(provider, featureId) {
  return provider.features?.[featureId]?.note ?? "";
}

function matchesFeatureRequirement(provider, featureId, strictYes = state.strictYes) {
  const status = getStatus(provider, featureId);
  // E2EE is always full Yes only — Partial (paid add-on / vault-only) does not count
  if (featureId === "e2ee" || strictYes) return status === "yes";
  return status === "yes" || status === "partial";
}

function scoreProvider(provider) {
  const features = state.data.features;
  let score = 0;
  for (const feature of features) {
    score += STATUS_SCORE[getStatus(provider, feature.id)] ?? 0;
  }
  if (state.requiredFeatures.size) {
    let matched = 0;
    for (const featureId of state.requiredFeatures) {
      if (matchesFeatureRequirement(provider, featureId)) matched += 1;
    }
    score += matched * 10;
  }
  return score;
}

/* ——— Storage range ———
 * The slider steps over real plan sizes (paid tiers + free plans), so every stop matches something.
 */
function storageStops() {
  const sizes = new Set(pricingTiers(undefined, { withDefaults: false }).map((tier) => tier.gb));
  for (const provider of state.data.providers) {
    const free = parseFreeGb(provider.free_storage);
    if (free > 0 && free < SELF_HOSTED_GB) sizes.add(free);
  }
  return [...sizes].sort((a, b) => a - b);
}

function formatGb(gb) {
  if (gb === Number.POSITIVE_INFINITY) return "Unlimited";
  if (gb >= 1024) return `${+(gb / 1024).toFixed(1)} TB`;
  return `${+gb.toFixed(2)} GB`;
}

function storageRangeActive(filters = state) {
  return filters.storageMin != null || filters.storageMax != null;
}

function inStorageRange(gb, filters = state) {
  return (
    (filters.storageMin == null || gb >= filters.storageMin) &&
    (filters.storageMax == null || gb <= filters.storageMax)
  );
}

/** Plan sizes a provider offers: priced tiers plus its free plan. */
function providerSizes(provider) {
  const sizes = pricingTiers([provider], { withDefaults: false }).map((tier) => tier.gb);
  const free = parseFreeGb(provider.free_storage);
  if (free > 0 && free < SELF_HOSTED_GB) sizes.push(free);
  return sizes;
}

function nearestStopIndex(stops, gb, fallback) {
  if (gb == null) return fallback;
  let best = fallback;
  let bestDiff = Number.POSITIVE_INFINITY;
  stops.forEach((stop, index) => {
    const diff = Math.abs(stop - gb);
    if (diff < bestDiff) {
      best = index;
      bestDiff = diff;
    }
  });
  return best;
}

/** Sync the two thumbs, the filled track and the label with state. */
function renderStorageRange() {
  const stops = storageStops();
  const minInput = $("storage-min");
  const maxInput = $("storage-max");
  const last = stops.length - 1;
  minInput.max = maxInput.max = String(last);
  minInput.value = String(nearestStopIndex(stops, state.storageMin, 0));
  maxInput.value = String(nearestStopIndex(stops, state.storageMax, last));

  const from = (Number(minInput.value) / last) * 100;
  const to = (Number(maxInput.value) / last) * 100;
  const track = $("storage-range");
  track.style.setProperty("--from", `${from}%`);
  track.style.setProperty("--to", `${to}%`);

  $("storage-scale-min").textContent = formatGb(stops[0]);
  $("storage-scale-max").textContent = formatGb(stops[last]);
  const min = state.storageMin;
  const max = state.storageMax;
  $("storage-range-label").textContent =
    min == null && max == null
      ? "Any size"
      : min != null && max != null
        ? min === max
          ? `Exactly ${formatGb(min)}`
          : `${formatGb(min)} – ${formatGb(max)}`
        : min != null
          ? `${formatGb(min)} or more`
          : `Up to ${formatGb(max)}`;
}

function onStorageInput(event) {
  const stops = storageStops();
  const last = stops.length - 1;
  let lo = Number($("storage-min").value);
  let hi = Number($("storage-max").value);
  // Thumbs can't cross: push the other one along.
  if (lo > hi) {
    if (event.target.id === "storage-min") hi = lo;
    else lo = hi;
  }
  state.storageMin = lo === 0 ? null : stops[lo];
  state.storageMax = hi === last ? null : stops[hi];
  enablePricingView();
  render();
}

function fileLimitGb(provider) {
  const text = String(provider.file_limit ?? "").toLowerCase();
  if (text.includes("no limit")) return Number.MAX_VALUE;
  return parseFreeGb(text);
}

function filterProviders(filters = state) {
  const query = filters.search.trim().toLowerCase();

  return state.data.providers.filter((provider) => {
    if (query) {
      const haystack = [
        provider.name,
        provider.hq,
        provider.region,
        provider.summary,
        provider.free_storage,
        provider.bandwidth,
        provider.file_limit,
        provider.file_limit_tip,
        provider.speed_warning,
        provider.important_note,
        provider.important_note_label,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    if (filters.regions.size) {
      if (!filters.regions.has(provider.region)) return false;
    } else if (provider.region === "Self-hosted") {
      // Self-hosted is opt-in via the region chip
      return false;
    }
    if (filters.freeTierOnly && !hasFreeTier(provider)) return false;
    if (filters.hideNotRecommended && provider.not_recommended) return false;
    if (storageRangeActive(filters) && !providerSizes(provider).some((gb) => inStorageRange(gb, filters))) {
      return false;
    }

    for (const featureId of filters.requiredFeatures) {
      if (!matchesFeatureRequirement(provider, featureId, filters.strictYes)) return false;
    }

    return true;
  });
}

function getFilteredProviders() {
  const list = filterProviders();

  const sorters = {
    "name-asc": (a, b) => a.name.localeCompare(b.name),
    "name-desc": (a, b) => b.name.localeCompare(a.name),
    "score-desc": (a, b) => scoreProvider(b) - scoreProvider(a) || a.name.localeCompare(b.name),
    region: (a, b) => a.region.localeCompare(b.region) || a.name.localeCompare(b.name),
    "file-desc": (a, b) => fileLimitGb(b) - fileLimitGb(a) || a.name.localeCompare(b.name),
    "free-desc": (a, b) => parseFreeGb(b.free_storage) - parseFreeGb(a.free_storage) || a.name.localeCompare(b.name),
  };

  if (state.sort === "price") {
    const needGb = state.needGb ?? DEFAULT_NEED_GB;
    const ranks = new Map(list.map((provider) => [provider.id, planRank(provider, needGb)]));
    return list.sort((a, b) => ranks.get(a.id) - ranks.get(b.id) || a.name.localeCompare(b.name));
  }
  return list.sort(sorters[state.sort] ?? sorters["name-asc"]);
}

function reportLink(provider, className = "report-link") {
  return `<button type="button" class="${className}" data-action="report" data-id="${escapeHtml(provider.id)}">Report wrong info</button>`;
}

/* ——— "Report wrong info" form → POST /api/reports (see functions/api/reports.js) ——— */
function openReportDialog(providerId) {
  const dialog = $("report-dialog");
  const form = $("report-form");
  const select = form.elements.provider;
  if (select.options.length === 0) {
    const names = state.data.providers.map((p) => p.name).sort((a, b) => a.localeCompare(b));
    select.innerHTML = `<option value="">Choose a provider…</option>${names
      .map((name) => `<option>${escapeHtml(name)}</option>`)
      .join("")}`;
  }
  form.reset();
  setReportStatus("");
  form.querySelector('[type="submit"]').disabled = false;
  const provider = state.data.providers.find((p) => p.id === providerId);
  select.value = provider ? provider.name : "";

  if ($("drawer").open) $("drawer").close();
  dialog.showModal();
  (provider ? form.elements.correct : select).focus();
}

function setFormStatus(form, message, kind = "") {
  const status = form.querySelector(".form-status");
  status.textContent = message;
  status.dataset.kind = kind;
}

function setReportStatus(message, kind = "") {
  setFormStatus($("report-form"), message, kind);
}

/** POST a form to the report API (worker/index.js) and show the outcome in the form. */
async function sendToApi(form, dialog, payload) {
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  setFormStatus(form, "Sending…");
  try {
    const apiBase = String(state.data.meta.apiBase || "").replace(/[/]$/, "");
    if (!apiBase) throw new Error("Reporting isn't set up yet.");
    const response = await fetch(`${apiBase}/api/reports`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(result.error || "Couldn't send it."), { status: response.status });
    }
    setFormStatus(form, "Thanks! It was sent.", "ok");
    setTimeout(() => dialog.close(), 1600);
  } catch (error) {
    // Limit messages (429) already say what to do; other errors get a retry hint.
    const message = error.status === 429 ? error.message : `${error.message} Please try again later.`;
    setFormStatus(form, message, "error");
    button.disabled = false;
  }
}

async function submitReport(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  if (!data.provider || !data.correct.trim()) {
    setReportStatus("Please pick a provider and say what it should be.", "error");
    return;
  }
  await sendToApi(form, $("report-dialog"), { kind: "correction", ...data });
}

/* ——— General feedback: provider suggestions, ideas, bugs ——— */
function openFeedbackDialog() {
  const form = $("feedback-form");
  form.reset();
  setFormStatus(form, "");
  form.querySelector('[type="submit"]').disabled = false;
  if ($("drawer").open) $("drawer").close();
  $("feedback-dialog").showModal();
  form.elements.message.focus();
}

async function submitFeedback(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  if (!data.message.trim()) {
    setFormStatus(form, "Please write a message.", "error");
    return;
  }
  await sendToApi(form, $("feedback-dialog"), { kind: "general", ...data });
}

function maxCompare() {
  return state.data?.meta?.maxCompare ?? 8;
}

function toggleShortlist(providerId) {
  if (state.shortlist.has(providerId)) {
    state.shortlist.delete(providerId);
  } else {
    if (state.shortlist.size >= maxCompare()) {
      showToast(`You can compare up to ${maxCompare()} providers at once.`);
      return;
    }
    state.shortlist.add(providerId);
  }
  render();

  if ($("drawer").open && state.drawerProviderId === providerId) {
    openDrawer(providerId);
  }
}

const PARTIAL_FALLBACK_TIP =
  "Limited, paid, local-only, or folder-scoped support — not a full Yes.";

function statusPill(status, note, { showNote = true } = {}) {
  const label = STATUS_LABEL[status] ?? status;
  const visibleNote = showNote && note ? `<span class="note-tip">${escapeHtml(note)}</span>` : "";
  const tipText =
    note || (status === "partial" ? PARTIAL_FALLBACK_TIP : "");
  const tipAttrs = tipText
    ? ` tabindex="0" data-tip="${escapeHtml(tipText)}" class="status-pill ${status} has-tip"`
    : ` class="status-pill ${status}"`;

  return `
    <div class="status-cell">
      <span${tipAttrs}>
        <i class="dot ${status}" aria-hidden="true"></i>
        <span class="status-text">${label}</span>
      </span>
      ${visibleNote}
    </div>
  `;
}

function speedWarning(provider) {
  if (!provider.speed_warning) return "";
  return `
    <div class="speed-warning" title="${escapeHtml(provider.speed_warning)}">
      <span class="speed-warning-label">Speed</span>
      <span>${escapeHtml(provider.speed_warning)}</span>
    </div>
  `;
}

function importantNoteTeaser(text) {
  const compact = stripRichNote(text);
  if (!compact) return "";
  if (compact.length <= 160) return compact;
  return `${compact.slice(0, 157).trimEnd()}…`;
}

function importantNote(provider, { open = false } = {}) {
  if (!provider.important_note) return "";
  const label = provider.important_note_label || "Important";
  const tip = importantNoteTeaser(provider.important_note);
  return `
    <details class="provider-note" ${open ? "open" : ""}>
      <summary class="provider-note-summary has-tip" tabindex="0" data-tip="${escapeHtml(tip)}">
        <span class="provider-note-label">${escapeHtml(label)}</span>
        <span class="provider-note-hint">tap to read</span>
      </summary>
      <div class="provider-note-body">${formatRichNote(provider.important_note)}</div>
    </details>
  `;
}

function notRecommendedBadge(provider) {
  if (!provider.not_recommended) return "";
  return `<span class="not-recommended-badge" title="Marked not recommended">Not recommended</span>`;
}

function noticeTags(provider) {
  const id = escapeHtml(provider.id);
  const tag = (label, tip) =>
    `<button type="button" class="notice-tag has-tip" data-action="details" data-id="${id}" data-tip="${escapeHtml(tip)}">${escapeHtml(label)}</button>`;
  const tags = [
    notRecommendedBadge(provider),
    provider.important_note
      ? tag(provider.important_note_label || "Important", importantNoteTeaser(provider.important_note))
      : "",
    provider.speed_warning ? tag("Speed limit", provider.speed_warning) : "",
  ].join("");
  return tags ? `<div class="provider-tags">${tags}</div>` : "";
}

function providerCell(provider) {
  const id = escapeHtml(provider.id);
  const name = escapeHtml(provider.name);
  const shortlisted = state.shortlist.has(provider.id);
  const compareLabel = shortlisted ? "Remove from shortlist" : "Add to shortlist";
  return `
    <div class="provider-cell">
      ${providerAvatar(provider)}
      <div class="provider-meta">
        <button type="button" class="provider-name" data-action="details" data-id="${id}">${name}</button>
        <span class="provider-sub">${escapeHtml(provider.hq)}</span>
      </div>
      <div class="row-actions">
        <button
          type="button"
          class="icon-action ${shortlisted ? "is-active" : ""}"
          data-action="shortlist"
          data-id="${id}"
          title="${compareLabel}"
          aria-label="${compareLabel}: ${name}"
          aria-pressed="${shortlisted}"
        >${shortlisted ? UI_ICONS.check : UI_ICONS.plus}</button>
        <button
          type="button"
          class="icon-action"
          data-action="details"
          data-id="${id}"
          title="Details"
          aria-label="Details: ${name}"
        >${UI_ICONS.info}</button>
      </div>
      ${noticeTags(provider)}
    </div>
  `;
}

function tippedValue(value, tip) {
  const text = escapeHtml(value || "—");
  if (!tip) return `<span class="value">${text}</span>`;
  return `<span class="value has-tip" tabindex="0" data-tip="${escapeHtml(tip)}">${text}</span>`;
}

function bandwidthValue(provider) {
  return tippedValue(provider.bandwidth, BANDWIDTH_TIPS[provider.bandwidth]);
}

function tipLabel(text, tip) {
  return `
    <span class="label tip-label has-tip" tabindex="0" data-tip="${escapeHtml(tip)}">
      ${escapeHtml(text)}
      <span class="tip-mark" aria-hidden="true">?</span>
    </span>
  `;
}

function bandwidthLabel() {
  return tipLabel("Traffic", BANDWIDTH_LABEL_TIP);
}

function fileLimitLabel() {
  return tipLabel("Max file", FILE_LIMIT_LABEL_TIP);
}

function fileLimitValue(provider) {
  return tippedValue(provider.file_limit, provider.file_limit_tip);
}

function limitRows(provider) {
  return `
    <div class="limit-row">
      <span class="label">Free</span>
      <span class="value">${escapeHtml(provider.free_storage || "—")}</span>
    </div>
    <div class="limit-row">
      ${bandwidthLabel()}
      ${bandwidthValue(provider)}
    </div>
    <div class="limit-row">
      ${fileLimitLabel()}
      ${fileLimitValue(provider)}
    </div>
  `;
}

const DEFAULT_PRICING_TIERS = ["1tb"];

/**
 * Tiers offered across the given providers (all providers by default).
 * Pass `withDefaults: false` to get only sizes those providers actually sell.
 */
function pricingTiers(providers = state.data?.providers ?? [], { withDefaults = true } = {}) {
  const byGb = new Map();

  for (const key of withDefaults ? DEFAULT_PRICING_TIERS : []) {
    const parsed = parsePricingKey(key);
    if (!parsed) continue;
    byGb.set(parsed.gb, {
      id: parsed.id,
      label: parsed.label,
      gb: parsed.gb,
    });
  }

  for (const provider of providers) {
    for (const [key, value] of Object.entries(provider.pricing || {})) {
      const parsed = parsePricingKey(key);
      if (!parsed || value == null || String(value).trim() === "") continue;
      if (!byGb.has(parsed.gb)) {
        byGb.set(parsed.gb, {
          id: parsed.id,
          label: parsed.label,
          gb: parsed.gb,
        });
      }
    }
  }
  return [...byGb.values()].sort((a, b) => a.gb - b.gb);
}

function fillNeedOptions() {
  $("need").innerHTML = `<option value="">Any size</option>${NEED_SIZES.map(
    (gb) => `<option value="${gb}">${formatGb(gb)}</option>`
  ).join("")}`;
}

function snapNeed(gb) {
  if (!gb) return null;
  return NEED_SIZES.find((size) => size >= gb) ?? NEED_SIZES.at(-1);
}

function setNeed(gb) {
  state.needGb = gb;
  if (gb) {
    state.showPricing = true;
    state.sort = "price";
  } else if (state.sort === "price") {
    state.sort = "name-asc";
  }
}

function setSort(value) {
  state.sort = value;
  if (value === "price") {
    state.needGb ??= DEFAULT_NEED_GB;
    state.showPricing = true;
  }
}

function enablePricingView() {
  if (state.showPricing) return;
  state.showPricing = true;
  const checkbox = $("show-pricing");
  if (checkbox) checkbox.checked = true;
}

const BROWSE_PRICE_ROWS = 3;
const DETAIL_PRICE_ROWS = 8;
const INLINE_NOTE_LENGTH = 40;
const UNLIMITED_DISTANCE = 1.5;

function focusSizeGb() {
  const wanted = state.needGb ?? DEFAULT_NEED_GB;
  return Math.min(Math.max(wanted, state.storageMin ?? 0), state.storageMax ?? Number.POSITIVE_INFINITY);
}

function keyTiers(tiers, limit) {
  if (tiers.length <= limit + 1) return tiers;
  const focus = focusSizeGb();
  const distance = (tier) =>
    Number.isFinite(tier.gb) ? Math.abs(Math.log2(tier.gb / focus)) : UNLIMITED_DISTANCE;
  const closest = new Set([...tiers].sort((a, b) => distance(a) - distance(b)).slice(0, limit));
  return tiers.filter((tier) => closest.has(tier));
}

function pricingNote(provider, shorten) {
  const text = provider.pricing_note;
  if (!text) return "";
  if (!shorten || text.length <= INLINE_NOTE_LENGTH) {
    return `<p class="pricing-note">${escapeHtml(text)}</p>`;
  }
  return `<button type="button" class="more-prices has-tip" data-action="details" data-id="${escapeHtml(provider.id)}" data-tip="${escapeHtml(text)}">Price notes</button>`;
}

function pricingCell(
  provider,
  { limit = DETAIL_PRICE_ROWS, shortenNote = false, allSizes = state.showUnavailableSizes } = {}
) {
  const tiers = (allSizes ? pricingTiers() : pricingTiers([provider], { withDefaults: false })).filter(
    (tier) => !storageRangeActive() || inStorageRange(tier.gb)
  );
  const note = pricingNote(provider, shortenNote);
  if (!tiers.length) {
    return `<div class="limits-cell pricing-cell">${note || `<span class="value">—</span>`}</div>`;
  }

  const expanded = allSizes || state.expandedPricing.has(provider.id);
  const shortList = keyTiers(tiers, limit);
  const visible = expanded ? tiers : shortList;
  const match = state.needGb ? planForSize(provider, state.needGb) : null;
  const rows = visible
    .map(
      (tier) => `
        <div class="limit-row${match?.kind === "plan" && match.gb === tier.gb ? " is-match" : ""}">
          <span class="label">${escapeHtml(tier.label)}</span>
          ${priceHtml(getPricingValue(provider, tier.id))}
        </div>
      `
    )
    .join("");
  const hiddenCount = tiers.length - shortList.length;
  const toggle =
    !allSizes && hiddenCount > 0
      ? `<button type="button" class="more-prices" data-action="more-prices" data-id="${escapeHtml(provider.id)}"
          aria-expanded="${expanded}">${expanded ? "Show fewer" : `+${hiddenCount} more`}</button>`
      : "";

  return `
    <div class="limits-cell pricing-cell">
      ${rows}
      ${toggle || note ? `<div class="pricing-foot">${toggle}${note}</div>` : ""}
    </div>
  `;
}

function planSizeText(plan) {
  if (plan.kind === "free") return `${formatGb(plan.gb)} free plan`;
  const size = plan.kind === "usage" ? "Pay per use" : `${plan.label} plan`;
  const showRate = Number.isFinite(plan.gb) && terabytes(plan.gb) !== 1 && !parsePrice(plan.raw)?.oneTime;
  if (!showRate) return size;
  return `${size} · ${priceView(scalePrice(plan.raw, 1 / terabytes(plan.gb))).text}/TB`;
}

function planFit(provider, plan, { lowest = false } = {}) {
  if (!plan) {
    const largest = pricingTiers([provider], { withDefaults: false }).at(-1);
    return `
      <div class="plan-fit is-none">
        <p class="plan-price">No plan this big</p>
        ${largest ? `<p class="plan-size">Largest is ${escapeHtml(largest.label)}</p>` : ""}
      </div>
    `;
  }
  const perMonth = plan.kind !== "free" && !parsePrice(plan.raw)?.oneTime;
  return `
    <div class="plan-fit">
      <p class="plan-price">
        ${plan.kind === "free" ? `<span class="value">Free</span>` : priceHtml(plan.raw)}
        ${perMonth ? `<small>/mo</small>` : ""}
        ${lowest ? `<span class="plan-badge">Lowest</span>` : ""}
      </p>
      <p class="plan-size">${escapeHtml(planSizeText(plan))}</p>
    </div>
  `;
}

function lowestPlanRank(plans) {
  return Math.min(...plans.map((plan) => plan?.rank ?? NO_PLAN_RANK));
}

function needCell(provider, plan, lowestRank) {
  const planCount = pricingTiers([provider], { withDefaults: false }).length;
  const lowest = plan != null && plan.rank > 0 && plan.rank < ONE_TIME_RANK && plan.rank === lowestRank;
  const allPlans =
    planCount > 1 && !provider.pay_per_tb
      ? `<button type="button" class="more-prices" data-action="details" data-id="${escapeHtml(provider.id)}">${planCount} plans</button>`
      : "";
  const foot = allPlans + pricingNote(provider, true);
  return `
    <div class="pricing-cell">
      ${planFit(provider, plan, { lowest })}
      ${foot ? `<div class="pricing-foot">${foot}</div>` : ""}
    </div>
  `;
}

function ensureFloatingTip() {
  let tip = document.querySelector(".floating-tip");
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "floating-tip";
    tip.setAttribute("role", "tooltip");
    document.body.appendChild(tip);
  }
  return tip;
}

function placeFloatingTip(anchor, tipEl) {
  const rect = anchor.getBoundingClientRect();
  const margin = 8;
  tipEl.style.left = "0px";
  tipEl.style.top = "0px";
  const tipRect = tipEl.getBoundingClientRect();
  let left = rect.left;
  let top = rect.top - tipRect.height - margin;

  if (top < margin) top = rect.bottom + margin;
  if (left + tipRect.width > window.innerWidth - margin) {
    left = window.innerWidth - tipRect.width - margin;
  }
  if (left < margin) left = margin;

  tipEl.style.left = `${left}px`;
  tipEl.style.top = `${top}px`;
}

function showFloatingTip(anchor) {
  const text = anchor.getAttribute("data-tip");
  if (!text) return;
  const tipEl = ensureFloatingTip();
  tipEl.textContent = text;
  tipEl.classList.add("is-visible");
  placeFloatingTip(anchor, tipEl);
}

function hideFloatingTip() {
  const tipEl = document.querySelector(".floating-tip");
  if (tipEl) tipEl.classList.remove("is-visible");
}

function bindTooltipDelegation() {
  document.addEventListener("pointerover", (event) => {
    const anchor = event.target.closest("[data-tip]");
    if (!anchor) return;
    showFloatingTip(anchor);
  });

  document.addEventListener("pointerout", (event) => {
    const anchor = event.target.closest("[data-tip]");
    if (!anchor) return;
    const next = event.relatedTarget;
    if (next && anchor.contains(next)) return;
    hideFloatingTip();
  });

  document.addEventListener("focusin", (event) => {
    const anchor = event.target.closest("[data-tip]");
    if (anchor) showFloatingTip(anchor);
  });

  document.addEventListener("focusout", (event) => {
    const anchor = event.target.closest("[data-tip]");
    if (anchor) hideFloatingTip();
  });

  document.addEventListener("scroll", hideFloatingTip, true);
}

function renderFilterControls() {
  const featureBox = $("feature-filters");
  featureBox.innerHTML = state.data.features
    .map(
      (feature) => `
      <label class="check-chip">
        <input type="checkbox" data-feature-filter="${feature.id}" ${
          state.requiredFeatures.has(feature.id) ? "checked" : ""
        } />
        <span>${escapeHtml(feature.short || feature.label)}</span>
      </label>
    `
    )
    .join("");

  const regions = [...new Set(state.data.providers.map((p) => p.region))].sort((a, b) => {
    if (a === "Self-hosted") return 1;
    if (b === "Self-hosted") return -1;
    return a.localeCompare(b);
  });
  $("region-filters").innerHTML = regions
    .map(
      (region) => `
      <button
        type="button"
        class="chip ${state.regions.has(region) ? "is-active" : ""} ${
          region === "Self-hosted" ? "chip-optional" : ""
        }"
        data-region="${escapeHtml(region)}"
        title="${
          region === "Self-hosted"
            ? "Opt-in: show self-hosted options like Nextcloud"
            : escapeHtml(region)
        }"
      >${escapeHtml(region)}${
        region === "Self-hosted" ? '<span class="chip-note">opt-in</span>' : ""
      }</button>
    `
    )
    .join("");
}

function sortHead(label, tip, className, sort, reverse = "name-asc") {
  const active = state.sort === sort || (sort === "name-asc" && state.sort === "name-desc");
  const descending = state.sort.endsWith("-desc");
  const next = state.sort === sort ? reverse : sort;
  const tipAttrs = tip ? ` data-tip="${escapeHtml(tip)}"` : "";
  return `
    <th scope="col" role="columnheader" class="${className}"${
      active ? ` aria-sort="${descending ? "descending" : "ascending"}"` : ""
    }>
      <button type="button" class="sort-head" data-action="sort" data-id="${sort}" data-next="${next}"${tipAttrs}>${escapeHtml(label)}<i class="sort-arrow" aria-hidden="true"></i></button>
    </th>
  `;
}

function columnHead(label, tip, className) {
  return `
    <th scope="col" role="columnheader" class="${className}">
      <span class="has-tip" tabindex="0" data-tip="${escapeHtml(tip)}">${escapeHtml(label)}</span>
    </th>
  `;
}

function browseCell(label, className, html) {
  return `<td role="cell" class="${className}" data-label="${escapeHtml(label)}">${html}</td>`;
}

function renderBrowseTable(providers) {
  const table = $("browse-table");
  const thead = table.querySelector("thead");
  const tbody = table.querySelector("tbody");
  const features = state.data.features;
  const needGb = state.showPricing ? state.needGb : null;
  const currencyLabel = state.currency === "ORIGINAL" ? "" : ` · ${state.currency}`;
  const priceLabel = `${needGb ? `Price for ${formatGb(needGb)}` : "Price / month"}${currencyLabel}`;
  const plans = new Map(needGb ? providers.map((provider) => [provider.id, planForSize(provider, needGb)]) : []);
  const lowestRank = lowestPlanRank([...plans.values()]);
  table.classList.toggle("has-pricing", state.showPricing);

  thead.innerHTML = `
    <tr role="row">
      ${sortHead("Provider", "", "col-provider", "name-asc", "name-desc")}
      ${sortHead("Free", "Storage included without paying. Click to sort.", "col-limit", "free-desc")}
      ${columnHead("Traffic", BANDWIDTH_LABEL_TIP, "col-limit")}
      ${sortHead("Max file", `${FILE_LIMIT_LABEL_TIP} Click to sort.`, "col-limit", "file-desc")}
      ${state.showPricing ? sortHead(priceLabel, "Click to sort by lowest price.", "col-pricing", "price") : ""}
      ${features
        .map((feature) => columnHead(feature.short || feature.label, feature.description, "col-feature"))
        .join("")}
    </tr>
  `;

  tbody.innerHTML = providers
    .map((provider, index) => {
      const rowClass = [
        state.shortlist.has(provider.id) ? "is-shortlisted" : "",
        provider.not_recommended ? "is-not-recommended" : "",
        needGb && !plans.get(provider.id) ? "is-unfit" : "",
      ]
        .filter(Boolean)
        .join(" ");
      const free = `<span class="value">${escapeHtml(provider.free_storage || "—")}</span>`;
      const pricing = state.showPricing
        ? browseCell(
            priceLabel,
            "col-pricing",
            needGb
              ? needCell(provider, plans.get(provider.id), lowestRank)
              : pricingCell(provider, { limit: BROWSE_PRICE_ROWS, shortenNote: true })
          )
        : "";
      const cells = features
        .map((feature) =>
          browseCell(
            feature.short || feature.label,
            "col-feature",
            statusPill(getStatus(provider, feature.id), getNote(provider, feature.id), { showNote: false })
          )
        )
        .join("");

      return `
        <tr role="row" class="${rowClass}" data-provider-row="${escapeHtml(provider.id)}" style="--i:${index}">
          <th scope="row" role="rowheader" class="col-provider">${providerCell(provider)}</th>
          ${browseCell("Free", "col-limit", free)}
          ${browseCell("Traffic", "col-limit", bandwidthValue(provider))}
          ${browseCell("Max file", "col-limit", fileLimitValue(provider))}
          ${pricing}
          ${cells}
        </tr>
      `;
    })
    .join("");
}

function shortlistedProviders() {
  return [...state.shortlist].map((id) => state.data.providers.find((p) => p.id === id)).filter(Boolean);
}

function onlyMatch(providers, test) {
  const matches = providers.filter(test);
  return matches.length === 1 ? matches[0] : null;
}

function clearLeader(providers, score) {
  const ranked = [...providers].sort((a, b) => score(b) - score(a));
  return ranked.length > 1 && score(ranked[0]) > score(ranked[1]) ? ranked[0] : null;
}

function freeGb(provider) {
  const gb = parseFreeGb(provider.free_storage);
  return gb > 0 && gb < SELF_HOSTED_GB ? gb : 0;
}

function featureInText(feature) {
  return feature.label.replace(/^[A-Z](?=[a-z]+( |$))/, (letter) => letter.toLowerCase());
}

function compareInsights(selected) {
  const insights = new Map(selected.map((provider) => [provider.id, { good: [], bad: [] }]));
  const add = (provider, kind, text) => {
    if (provider) insights.get(provider.id)[kind].push(text);
  };

  const needGb = state.needGb ?? COMPARE_NEED_GB;
  const size = formatGb(needGb);
  const rank = (provider) => planRank(provider, needGb);
  add(
    clearLeader(selected.filter((provider) => rank(provider) < ONE_TIME_RANK), (provider) => -rank(provider)),
    "good",
    `Cheapest for ${size}`
  );
  add(clearLeader(selected, freeGb), "good", "Most free storage");

  for (const feature of state.data.features) {
    const has = (status) => (provider) => getStatus(provider, feature.id) === status;
    const full = selected.some(has("partial")) ? "full " : "";
    add(onlyMatch(selected, has("yes")), "good", `Only one with ${full}${featureInText(feature)}`);
    add(onlyMatch(selected, has("no")), "bad", `No ${featureInText(feature)}`);
  }

  for (const provider of selected) {
    const fileGb = fileLimitGb(provider);
    if (rank(provider) === NO_PLAN_RANK && provider.region !== "Self-hosted") add(provider, "bad", `No ${size} plan`);
    if (fileGb > 0 && fileGb <= SMALL_FILE_LIMIT_GB) add(provider, "bad", `${provider.file_limit} max file`);
    if (provider.speed_warning) add(provider, "bad", "Speed limit");
  }
  return insights;
}

function verdictList(items, kind) {
  if (!items.length) return `<span class="value">—</span>`;
  return `<ul class="verdicts ${kind}">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function renderCompareTable() {
  const selected = shortlistedProviders();
  const table = $("compare-table");
  const enough = selected.length >= 2;
  $("compare-empty").hidden = enough;
  $("compare-wrap").hidden = !enough;
  $("compare-bar").hidden = !enough;
  if (!enough) return;

  table.style.setProperty("--cols", selected.length);
  $("compare-wrap").classList.toggle("is-wide", selected.length > COMPARE_FIT_COLUMNS);

  table.querySelector("thead").innerHTML = `
    <tr>
      <th scope="col">Feature</th>
      ${selected
        .map(
          (provider) => `
        <th scope="col" class="compare-provider${provider.not_recommended ? " is-not-recommended" : ""}">
          <div class="compare-provider-head">
            ${providerAvatar(provider)}
            <button type="button" class="provider-name-text compare-name" data-action="details" data-id="${escapeHtml(provider.id)}">${escapeHtml(provider.name)}</button>
            <button type="button" class="compare-remove" data-action="shortlist" data-id="${escapeHtml(provider.id)}" aria-label="Remove ${escapeHtml(provider.name)}" title="Remove">×</button>
            ${notRecommendedBadge(provider)}
            <div class="provider-sub">${escapeHtml(provider.hq)}</div>
            <div class="compare-links">
              <a class="report-link" href="${escapeHtml(provider.url)}" target="_blank" rel="noopener noreferrer">Visit site</a>
              ${reportLink(provider)}
            </div>
          </div>
        </th>
      `
        )
        .join("")}
    </tr>
  `;

  const insights = compareInsights(selected);
  const verdictRow = (label, kind) => ({
    label,
    description: "Next to the others here.",
    applies: (provider) => insights.get(provider.id)[kind].length > 0,
    render: (provider) => verdictList(insights.get(provider.id)[kind], kind),
  });

  const currencyNote = state.currency === "ORIGINAL" ? "" : ` (${state.currency})`;
  const rows = [verdictRow("Stands out for", "good"), verdictRow("Falls short on", "bad")];

  if (state.needGb) {
    const plans = new Map(selected.map((provider) => [provider.id, planForSize(provider, state.needGb)]));
    rows.push({
      label: `Price for ${formatGb(state.needGb)}${currencyNote}`,
      description: "Cheapest plan with at least this much.",
      render: (provider) => planFit(provider, plans.get(provider.id)),
    });
  }

  rows.push(
    {
      label: "Free storage",
      description: "Storage included without paying.",
      same: (provider) => provider.free_storage,
      render: (provider) => `<span class="value">${escapeHtml(provider.free_storage || "—")}</span>`,
    },
    {
      label: "Traffic",
      description: "How much you can upload and download.",
      same: (provider) => provider.bandwidth,
      render: (provider) => bandwidthValue(provider),
    },
    {
      label: "Max file",
      description: "Largest single file you can upload.",
      same: (provider) => provider.file_limit,
      render: (provider) => fileLimitValue(provider),
    }
  );

  if (state.showPricing && state.showUnavailableSizes) {
    for (const tier of pricingTiers(selected, { withDefaults: false })) {
      if (storageRangeActive() && !inStorageRange(tier.gb)) continue;
      rows.push({
        label: `Price /mo · ${tier.label}${currencyNote}`,
        description: "Month-to-month plan price for this capacity.",
        render: (provider) => priceHtml(getPricingValue(provider, tier.id)),
      });
    }
  } else if (state.showPricing) {
    rows.push({
      label: `Plans / month${currencyNote}`,
      description: "Sizes each provider sells, with month-to-month prices.",
      render: (provider) => pricingCell(provider),
    });
  }

  for (const feature of state.data.features) {
    rows.push({
      label: feature.label,
      description: feature.description,
      same: (provider) => getStatus(provider, feature.id),
      render: (provider) => statusPill(getStatus(provider, feature.id), getNote(provider, feature.id)),
    });
  }

  rows.push(
    {
      label: "Speed limit",
      description: "Download throttling to know about.",
      applies: (provider) => provider.speed_warning,
      render: (provider) =>
        provider.speed_warning
          ? `<div class="compare-speed">${speedWarning(provider)}</div>`
          : `<span class="value">—</span>`,
    },
    {
      label: "Important note",
      description: "Read before you sign up.",
      applies: (provider) => provider.important_note,
      render: (provider) =>
        provider.important_note
          ? `<div class="compare-note">${importantNote(provider, { open: true })}</div>`
          : `<span class="value">—</span>`,
    }
  );

  const relevant = rows.filter((row) => !row.applies || selected.some(row.applies));
  const identical = relevant.filter((row) => row.same && new Set(selected.map(row.same)).size === 1);
  const visible = state.onlyDifferences ? relevant.filter((row) => !identical.includes(row)) : relevant;

  $("compare-summary").textContent = `${selected.length} providers side by side`;
  $("only-differences-count").textContent = `(${identical.length} identical ${identical.length === 1 ? "row" : "rows"}${
    state.onlyDifferences ? " hidden" : ""
  })`;

  table.querySelector("tbody").innerHTML = visible
    .map(
      (row) => `
      <tr>
        <th scope="row">
          <div class="feature-head">
            <span>${escapeHtml(row.label)}</span>
            <small>${escapeHtml(row.description)}</small>
          </div>
        </th>
        ${selected.map((provider) => `<td>${row.render(provider)}</td>`).join("")}
      </tr>
    `
    )
    .join("");
}

function renderShortlistBar() {
  const bar = $("shortlist-bar");
  const chips = $("shortlist-chips");
  const count = state.shortlist.size;
  $("shortlist-count").textContent = String(count);

  if (!count || (state.view === "compare" && count > 1)) {
    bar.hidden = true;
    chips.innerHTML = "";
    return;
  }

  bar.hidden = false;
  $("open-compare").disabled = count < 2;
  $("open-compare").textContent = count < 2 ? "Add one more to compare" : `Compare ${count}`;
  const selected = shortlistedProviders();
  chips.innerHTML = selected
    .map(
      (provider) => `
      <span class="shortlist-chip" data-chip="${provider.id}">
        ${escapeHtml(provider.name)}
        <button type="button" data-action="shortlist" data-id="${provider.id}" aria-label="Remove ${escapeHtml(provider.name)}">×</button>
      </span>
    `
    )
    .join("");
}

function drawerSequence() {
  const list = state.view === "compare" ? shortlistedProviders() : getFilteredProviders();
  const known = list.some((provider) => provider.id === state.drawerProviderId);
  return known ? list : state.data.providers;
}

function stepDrawer(step) {
  const list = drawerSequence();
  const index = list.findIndex((provider) => provider.id === state.drawerProviderId);
  const next = list[(index + step + list.length) % list.length];
  openDrawer(next.id);
  $("drawer").querySelector(".drawer-panel").scrollTop = 0;
  $("drawer-content").querySelector(`[data-action="drawer-step"][data-step="${step}"]`)?.focus();
}

function drawerNav() {
  const list = drawerSequence();
  if (list.length < 2) return "";
  const index = list.findIndex((provider) => provider.id === state.drawerProviderId);
  const button = (step, label, arrow) =>
    `<button type="button" class="drawer-step" data-action="drawer-step" data-step="${step}" aria-label="${label}" title="${label}">${arrow}</button>`;
  return `
    <div class="drawer-nav">
      ${button(-1, "Previous provider", "←")}
      ${button(1, "Next provider", "→")}
      <span>${index + 1} of ${list.length}</span>
    </div>
  `;
}

function openDrawer(providerId) {
  const provider = state.data.providers.find((p) => p.id === providerId);
  if (!provider) return;

  state.drawerProviderId = provider.id;
  const shortlisted = state.shortlist.has(provider.id);
  $("drawer-content").innerHTML = `
    ${drawerNav()}
    <div class="drawer-hero">
      ${providerAvatar(provider)}
      <div>
        <h2><span class="provider-name-text">${escapeHtml(provider.name)}</span> ${notRecommendedBadge(provider)}</h2>
        <p>${escapeHtml(provider.hq)} · ${escapeHtml(provider.region)}</p>
      </div>
    </div>
    <p class="drawer-summary">${escapeHtml(provider.summary)}</p>
    <div class="drawer-actions">
      <a class="btn-primary" href="${escapeHtml(provider.url)}" target="_blank" rel="noopener noreferrer">Visit site</a>
      <button type="button" class="btn-ghost" data-action="shortlist" data-id="${provider.id}" aria-pressed="${shortlisted}">
        ${shortlisted ? "✓ Shortlisted" : "Add to shortlist"}
      </button>
      ${reportLink(provider, "btn-ghost report-btn")}
    </div>
    ${
      provider.speed_warning || provider.important_note
        ? `<div class="drawer-notices">${speedWarning(provider)}${importantNote(provider, { open: true })}</div>`
        : ""
    }
    <div class="drawer-facts">
      <section>
        <h3>Limits</h3>
        <div class="limits-cell">${limitRows(provider)}</div>
      </section>
      <section>
        <h3>Price / month</h3>
        ${pricingCell(provider, { allSizes: false })}
      </section>
    </div>
    <div class="drawer-features">
      ${state.data.features
        .map((feature) => {
          const status = getStatus(provider, feature.id);
          const note = getNote(provider, feature.id);
          return `
            <article class="drawer-feature">
              <div class="drawer-feature-top">
                <h3>${escapeHtml(feature.label)}</h3>
                <span${
                  status === "partial"
                    ? ` class="status-pill ${status} has-tip" tabindex="0" data-tip="${escapeHtml(note || PARTIAL_FALLBACK_TIP)}"`
                    : ` class="status-pill ${status}"`
                }>
                  <i class="dot ${status}" aria-hidden="true"></i>
                  ${STATUS_LABEL[status]}
                </span>
              </div>
              <p>${escapeHtml(note || feature.description)}</p>
            </article>
          `;
        })
        .join("")}
    </div>
  `;

  if (!$("drawer").open) $("drawer").showModal();
  syncUrl();
}

function renderMeta() {
  $("tagline").textContent = state.data.meta.tagline;
  $("updated").textContent = `Updated ${state.data.meta.updated} · ${state.data.providers.length} providers in dataset`;
  $("disclaimer").textContent = state.data.meta.disclaimer;
  $("max-compare").textContent = String(maxCompare());
  document.querySelectorAll(".max-compare-label").forEach((el) => {
    el.textContent = String(maxCompare());
  });
  document.title = state.data.meta.title;
}

function hiddenFilterCount() {
  return (
    state.regions.size +
    [storageRangeActive(), state.strictYes, state.freeTierOnly, state.hideNotRecommended].filter(Boolean).length
  );
}

function activeFilters() {
  const shortName = (id) => {
    const feature = state.data.features.find((f) => f.id === id);
    return feature?.short || feature?.label || id;
  };
  const without = (id) => new Set([...state.requiredFeatures].filter((other) => other !== id));
  return [
    state.search.trim() && { label: `“${state.search.trim()}”`, change: { search: "" } },
    ...[...state.requiredFeatures].map((id) => ({
      label: shortName(id),
      change: { requiredFeatures: without(id) },
    })),
    state.regions.size && { label: [...state.regions].join(" / "), change: { regions: new Set() } },
    storageRangeActive() && { label: "Plan size", change: { storageMin: null, storageMax: null } },
    state.strictYes && { label: "Strict Yes only", change: { strictYes: false } },
    state.freeTierOnly && { label: "Has free tier", change: { freeTierOnly: false } },
    state.hideNotRecommended && { label: "Hide not-recommended", change: { hideNotRecommended: false } },
  ].filter(Boolean);
}

function usefulDrops() {
  return activeFilters()
    .map((filter) => ({ ...filter, count: filterProviders({ ...state, ...filter.change }).length }))
    .filter((filter) => filter.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);
}

function renderEmptyState(isEmpty) {
  const box = $("empty-state");
  box.hidden = !isEmpty;
  if (!isEmpty) return;
  const drops = usefulDrops();
  box.innerHTML = `
    <p>${drops.length ? "Nothing matches all of that. Drop one of these:" : "Nothing matches all of that."}</p>
    <div class="empty-actions">
      ${drops
        .map(
          (drop, index) => `
        <button type="button" class="btn-ghost" data-action="drop-filter" data-id="${index}">
          ${escapeHtml(drop.label)} <small>→ ${drop.count} ${drop.count === 1 ? "provider" : "providers"}</small>
        </button>`
        )
        .join("")}
      <button type="button" class="linkish" data-action="reset">Reset everything</button>
    </div>
  `;
}

function sameFilterValue(a, b) {
  if (a instanceof Set) return a.size === b.size && [...a].every((item) => b.has(item));
  return a === b;
}

function isPresetActive(preset) {
  const wanted = { ...defaultFilters(), ...preset.filters() };
  return Object.entries(wanted).every(([key, value]) => sameFilterValue(value, state[key]));
}

function renderPresets() {
  $("presets").innerHTML = PRESETS.map(
    (preset) =>
      `<button type="button" class="preset has-tip" data-action="preset" data-id="${preset.id}" data-tip="${escapeHtml(preset.tip)}" aria-pressed="${isPresetActive(preset)}">${escapeHtml(preset.label)}</button>`
  ).join("");
}

function applyPreset(id) {
  const preset = PRESETS.find((item) => item.id === id);
  if (!preset) return;
  const turnOff = isPresetActive(preset);
  Object.assign(state, defaultFilters(), turnOff ? {} : preset.filters());
  syncControls();
  render();
}

function resetFilters() {
  Object.assign(state, defaultFilters(), { currency: "ORIGINAL" });
  syncControls();
  render();
}

function renderFeatureHints() {
  for (const input of document.querySelectorAll("[data-feature-filter]")) {
    const id = input.dataset.featureFilter;
    const chip = input.closest(".check-chip");
    const count = filterProviders({
      ...state,
      requiredFeatures: new Set([...state.requiredFeatures, id]),
    }).length;
    chip.classList.toggle("is-dead", count === 0 && !input.checked);
    chip.title = `${count} ${count === 1 ? "provider" : "providers"}`;
  }
}

function syncControls() {
  $("search").value = state.search;
  $("sort").value = state.sort;
  $("need").value = state.needGb ? String(state.needGb) : "";
  $("currency").value = state.currency;
  $("strict-yes").checked = state.strictYes;
  $("free-tier-only").checked = state.freeTierOnly;
  $("hide-not-recommended").checked = state.hideNotRecommended;
  $("show-unavailable-sizes").checked = state.showUnavailableSizes;
  $("show-pricing").checked = state.showPricing;
  $("only-differences").checked = state.onlyDifferences;
  renderFilterControls();
}

let toastTimer = 0;

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2600);
}

async function copyLink() {
  syncUrl();
  try {
    await navigator.clipboard.writeText(location.href);
    showToast("Link copied. It opens exactly this view.");
  } catch {
    showToast("Couldn't copy. The address bar has the same link.");
  }
}

function keepFocus() {
  const el = document.activeElement;
  const root = el?.closest?.("#presets, #shortlist-bar, #browse-table, #compare-table");
  if (!root || !el.dataset.action) return () => {};
  const selector = ["action", "id"]
    .filter((key) => el.dataset[key])
    .map((key) => `[data-${key}="${CSS.escape(el.dataset[key])}"]`)
    .join("");
  return () => {
    if (document.contains(el)) return;
    root.querySelector(selector)?.focus({ preventScroll: true });
    hideFloatingTip();
  };
}

function renderMoreFilters() {
  const count = hiddenFilterCount();
  $("rail-body").hidden = !state.filtersOpen;
  $("more-filters").setAttribute("aria-expanded", String(state.filtersOpen));
  $("more-filters-count").textContent = String(count);
  $("more-filters-count").hidden = count === 0;
}

function render() {
  const restoreFocus = keepFocus();
  const providers = getFilteredProviders();
  $("result-count").textContent = `${providers.length} of ${state.data.providers.length} providers`;
  renderEmptyState(providers.length === 0);
  $("browse-table").hidden = providers.length === 0;

  renderBrowseTable(providers);
  renderCompareTable();
  renderShortlistBar();

  const browse = $("browse-view");
  const compare = $("compare-view");
  const browseBtn = $("view-browse");
  const compareBtn = $("view-compare");

  const showCompare = state.view === "compare";
  browse.hidden = showCompare;
  compare.hidden = !showCompare;
  browseBtn.classList.toggle("is-active", !showCompare);
  compareBtn.classList.toggle("is-active", showCompare);
  // Compare only uses currency + pricing switches; CSS hides the filters.
  document.querySelector(".app").classList.toggle("is-compare", showCompare);

  document.querySelector(".app").classList.toggle("has-need", state.needGb != null);

  renderPresets();
  renderFeatureHints();
  renderStorageRange();
  renderMoreFilters();
  animateChanges(providers);
  saveState();
  syncUrl();
  restoreFocus();
}

/** What the last render showed, so animations only play on real changes. */
const lastRender = { listKey: null, view: null, shortlist: new Set() };

function replayAnimation(el, className) {
  if (!el) return;
  el.classList.remove(className);
  void el.offsetWidth; // restart the CSS animation
  el.classList.add(className);
}

function animateChanges(providers) {
  const firstRender = lastRender.listKey === null;
  const listKey = `${state.showPricing}|${state.needGb}|${providers.map((p) => p.id).join(",")}`;
  $("browse-table").classList.toggle("rows-enter", listKey !== lastRender.listKey);

  if (!firstRender && state.view !== lastRender.view) {
    replayAnimation($(state.view === "compare" ? "compare-view" : "browse-view"), "view-enter");
  }

  if (!firstRender) {
    if (state.shortlist.size !== lastRender.shortlist.size) {
      replayAnimation($("shortlist-count"), "bump");
    }
    for (const id of state.shortlist) {
      if (lastRender.shortlist.has(id)) continue;
      document.querySelector(`[data-chip="${id}"]`)?.classList.add("pop-in");
      document
        .querySelector(`[data-provider-row="${id}"] [data-action="shortlist"]`)
        ?.classList.add("pop-in");
    }
  }

  lastRender.listKey = listKey;
  lastRender.view = state.view;
  lastRender.shortlist = new Set(state.shortlist);
}

const STORAGE_KEY = "cloud-comparison:state:v1";

/** Persist filters, sort, view and shortlist so they survive a reload. */
function saveState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        requiredFeatures: [...state.requiredFeatures],
        regions: [...state.regions],
        strictYes: state.strictYes,
        freeTierOnly: state.freeTierOnly,
        hideNotRecommended: state.hideNotRecommended,
        showUnavailableSizes: state.showUnavailableSizes,
        filtersOpen: state.filtersOpen,
        storageMin: state.storageMin,
        storageMax: state.storageMax,
        showPricing: state.showPricing,
        currency: state.currency,
        needGb: state.needGb,
        onlyDifferences: state.onlyDifferences,
        sort: state.sort,
        view: state.view,
        shortlist: [...state.shortlist],
      })
    );
  } catch {
    // Storage blocked or full: the app still works, it just won't remember.
  }
}

const URL_FLAGS = {
  prices: "showPricing",
  strict: "strictYes",
  freetier: "freeTierOnly",
  recommended: "hideNotRecommended",
  allsizes: "showUnavailableSizes",
  diff: "onlyDifferences",
};

function sizeParam(gb) {
  if (gb == null) return "";
  if (gb === Number.POSITIVE_INFINITY) return "unlimited";
  return gb >= 1024 ? `${+(gb / 1024).toFixed(2)}tb` : `${gb}gb`;
}

function syncUrl() {
  const params = new URLSearchParams();
  const put = (key, value) => {
    if (value) params.set(key, value);
  };
  put("q", state.search.trim());
  put("need", sizeParam(state.needGb));
  put("has", [...state.requiredFeatures].join(","));
  put("region", [...state.regions].join(","));
  put("min", sizeParam(state.storageMin));
  put("max", sizeParam(state.storageMax));
  for (const [key, name] of Object.entries(URL_FLAGS)) put(key, state[name] ? "1" : "");
  put("sort", state.sort === "name-asc" ? "" : state.sort);
  put("currency", state.currency === "ORIGINAL" ? "" : state.currency);
  put("compare", [...state.shortlist].join(","));
  put("view", state.view === "compare" ? "compare" : "");
  put("details", $("drawer").open ? state.drawerProviderId : "");

  const query = params.toString().replaceAll("%2C", ",");
  const next = `${location.pathname}${query ? `?${query}` : ""}${location.hash}`;
  if (next === `${location.pathname}${location.search}${location.hash}`) return;
  try {
    history.replaceState(null, "", next);
  } catch {
    return;
  }
}

function readUrlState() {
  const params = new URLSearchParams(location.search);
  const known = ["q", "need", "has", "region", "min", "max", "sort", "currency", "compare", "view", "details"];
  if (![...known, ...Object.keys(URL_FLAGS)].some((key) => params.has(key))) return null;
  const list = (key) => (params.get(key) || "").split(",").filter(Boolean);
  const size = (key) => parsePricingKey(params.get(key) || "")?.gb ?? null;
  return {
    search: (params.get("q") || "").slice(0, 100),
    needGb: size("need"),
    requiredFeatures: list("has"),
    regions: list("region"),
    storageMin: size("min"),
    storageMax: size("max"),
    ...Object.fromEntries(Object.entries(URL_FLAGS).map(([key, name]) => [name, params.get(key) === "1"])),
    sort: params.get("sort") || "name-asc",
    currency: params.get("currency"),
    shortlist: list("compare"),
    view: params.get("view") === "compare" ? "compare" : "browse",
  };
}

function readSavedState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

function restoreState() {
  const stored = readSavedState();
  const shared = readUrlState();
  const saved = shared
    ? {
        ...shared,
        filtersOpen: stored.filtersOpen,
        currency: shared.currency ?? stored.currency,
        shortlist: shared.shortlist.length ? shared.shortlist : stored.shortlist,
      }
    : stored;

  const featureIds = new Set(state.data.features.map((f) => f.id));
  const providerIds = new Set(state.data.providers.map((p) => p.id));
  const regions = new Set(state.data.providers.map((p) => p.region));
  const list = (value) => (Array.isArray(value) ? value : []);
  const validGb = (value) => (typeof value === "number" && value > 0 ? value : null);

  state.search = typeof saved.search === "string" ? saved.search : "";
  state.requiredFeatures = new Set(list(saved.requiredFeatures).filter((id) => featureIds.has(id)));
  state.regions = new Set(list(saved.regions).filter((r) => regions.has(r)));
  state.shortlist = new Set(
    list(saved.shortlist).filter((id) => providerIds.has(id)).slice(0, maxCompare())
  );
  state.strictYes = saved.strictYes === true;
  state.freeTierOnly = saved.freeTierOnly === true;
  state.hideNotRecommended = saved.hideNotRecommended === true;
  state.showUnavailableSizes = saved.showUnavailableSizes === true;
  state.onlyDifferences = saved.onlyDifferences === true;
  state.filtersOpen = saved.filtersOpen === true;
  state.storageMin = validGb(saved.storageMin);
  state.storageMax = validGb(saved.storageMax);
  state.needGb = snapNeed(validGb(saved.needGb));
  state.showPricing = saved.showPricing === true || state.needGb != null;
  if (saved.currency === "ORIGINAL" || CURRENCIES[saved.currency]) state.currency = saved.currency;
  if (saved.view === "browse" || saved.view === "compare") state.view = saved.view;

  const oldPriceSort = String(saved.sort ?? "").match(/^price-(.+)$/);
  if (oldPriceSort) {
    state.needGb = snapNeed(parsePricingKey(oldPriceSort[1])?.gb);
    setSort("price");
  } else if ([...$("sort").options].some((option) => option.value === saved.sort)) {
    setSort(saved.sort);
  }
}

function bindEvents() {
  $("search").addEventListener("input", (event) => {
    state.search = event.target.value;
    render();
  });

  $("sort").addEventListener("change", (event) => {
    setSort(event.target.value);
    syncControls();
    render();
  });

  $("need").addEventListener("change", (event) => {
    setNeed(Number(event.target.value) || null);
    syncControls();
    render();
  });

  $("currency").addEventListener("change", (event) => {
    state.currency = event.target.value;
    enablePricingView();
    render();
  });

  $("only-differences").addEventListener("change", (event) => {
    state.onlyDifferences = event.target.checked;
    render();
  });

  $("copy-link").addEventListener("click", copyLink);

  $("strict-yes").addEventListener("change", (event) => {
    state.strictYes = event.target.checked;
    render();
  });

  $("free-tier-only").addEventListener("change", (event) => {
    state.freeTierOnly = event.target.checked;
    render();
  });

  $("hide-not-recommended").addEventListener("change", (event) => {
    state.hideNotRecommended = event.target.checked;
    render();
  });

  $("storage-min").addEventListener("input", onStorageInput);
  $("storage-max").addEventListener("input", onStorageInput);

  $("show-unavailable-sizes").addEventListener("change", (event) => {
    state.showUnavailableSizes = event.target.checked;
    enablePricingView();
    render();
  });

  $("show-pricing").addEventListener("change", (event) => {
    state.showPricing = event.target.checked;
    if (!state.showPricing) setNeed(null);
    syncControls();
    render();
  });

  $("feature-filters").addEventListener("change", (event) => {
    const input = event.target.closest("[data-feature-filter]");
    if (!input) return;
    const id = input.dataset.featureFilter;
    if (input.checked) state.requiredFeatures.add(id);
    else state.requiredFeatures.delete(id);
    render();
  });

  $("region-filters").addEventListener("click", (event) => {
    const chip = event.target.closest("[data-region]");
    if (!chip) return;
    const region = chip.dataset.region;
    if (state.regions.has(region)) state.regions.delete(region);
    else state.regions.add(region);
    chip.classList.toggle("is-active");
    render();
  });

  $("more-filters").addEventListener("click", () => {
    state.filtersOpen = !state.filtersOpen;
    renderMoreFilters();
    saveState();
  });

  $("clear-filters").addEventListener("click", resetFilters);

  $("view-browse").addEventListener("click", () => {
    state.view = "browse";
    render();
  });

  $("view-compare").addEventListener("click", () => {
    state.view = "compare";
    render();
  });

  $("open-compare").addEventListener("click", () => {
    state.view = "compare";
    render();
  });

  for (const id of ["clear-shortlist", "clear-compare"]) {
    $(id).addEventListener("click", () => {
      state.shortlist.clear();
      render();
    });
  }

  document.addEventListener("click", (event) => {
    const actionEl = event.target.closest("[data-action]");
    if (!actionEl) return;
    const { action, id } = actionEl.dataset;
    if (action === "preset") applyPreset(id);
    if (action === "reset") resetFilters();
    if (action === "drawer-step") stepDrawer(Number(actionEl.dataset.step));
    if (action === "sort") {
      setSort(actionEl.dataset.next);
      syncControls();
      render();
    }
    if (action === "drop-filter") {
      Object.assign(state, usefulDrops()[Number(id)]?.change);
      syncControls();
      render();
    }
    if (action === "shortlist") toggleShortlist(id);
    if (action === "details") openDrawer(id);
    if (action === "report") openReportDialog(id);
    if (action === "feedback") openFeedbackDialog();
    if (action === "more-prices") {
      if (state.expandedPricing.has(id)) state.expandedPricing.delete(id);
      else state.expandedPricing.add(id);
      render();
      // The details panel renders its own copy of the cell; refresh it too.
      if ($("drawer").open && state.drawerProviderId === id) openDrawer(id);
    }
  });

  $("report-form").addEventListener("submit", submitReport);
  $("feedback-form").addEventListener("submit", submitFeedback);
  for (const dialog of [$("report-dialog"), $("feedback-dialog")]) {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog || event.target.closest("[data-close-dialog]")) dialog.close();
    });
  }

  $("drawer").addEventListener("click", (event) => {
    if (event.target === $("drawer")) $("drawer").close();
  });
  $("drawer").addEventListener("close", syncUrl);
  $("drawer").addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft") stepDrawer(-1);
    if (event.key === "ArrowRight") stepDrawer(1);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest("input, select, textarea, dialog") || state.view === "compare") return;
    event.preventDefault();
    $("search").focus();
  });
}

async function loadData() {
  // no-cache: always revalidate, so data edits show up on a normal reload.
  const response = await fetch("./data/providers.json", { cache: "no-cache" });
  if (!response.ok) {
    throw new Error(`Could not load providers.json (${response.status})`);
  }
  return response.json();
}

async function init() {
  try {
    state.data = await loadData();
    if (state.data.providers.length > 50) {
      console.warn("UI is tuned for up to 50 providers; dataset is larger.");
    }
    renderMeta();
    const ratesFresh = seedRates();
    fillNeedOptions();
    const linkedProvider = new URLSearchParams(location.search).get("details");
    restoreState();
    syncControls();
    bindEvents();
    bindTooltipDelegation();
    render();
    if (linkedProvider) openDrawer(linkedProvider);
    if (!ratesFresh) loadLiveRates();
  } catch (error) {
    $("browse-view").innerHTML = `<p class="error">${escapeHtml(error.message)}. Serve this folder over HTTP (for example <code>npx serve</code>) so the JSON can load.</p>`;
  }
}

init();
