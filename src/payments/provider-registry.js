// Provider adapters are registered by deployment configuration. No provider is enabled by default.
const adapters = new Map();
let defaultProviderCode = null;

function normalizeList(value, field) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !/^[A-Za-z0-9_-]{2,20}$/.test(item))) {
    throw new TypeError(`Provider ${field} must be an array of short codes`);
  }
  return [...new Set(value.map((item) => item.toUpperCase()))].sort();
}

function registerProvider(adapter, options = {}) {
  if (!adapter || typeof adapter.code !== "string" || !/^[a-z0-9_-]{2,50}$/.test(adapter.code) ||
      typeof adapter.createCheckout !== "function" || typeof adapter.verifyWebhook !== "function") {
    throw new TypeError("Invalid payment provider adapter");
  }
  if (adapters.has(adapter.code)) throw new Error(`Payment provider ${adapter.code} is already registered`);
  const capabilities = {
    countries: normalizeList(adapter.capabilities?.countries, "capabilities.countries"),
    currencies: normalizeList(adapter.capabilities?.currencies, "capabilities.currencies"),
    paymentMethods: normalizeList(adapter.capabilities?.paymentMethods, "capabilities.paymentMethods")
  };
  const registered = Object.freeze({ ...adapter, capabilities: Object.freeze(capabilities) });
  adapters.set(adapter.code, registered);
  if (options.default === true || adapter.isDefault === true || defaultProviderCode === null) {
    defaultProviderCode = adapter.code;
  }
  return registered;
}

function getProvider(code) {
  const selectedCode = code || defaultProviderCode;
  return selectedCode ? adapters.get(selectedCode) || null : null;
}

function listProviders() {
  return [...adapters.values()].map((adapter) => ({
    code: adapter.code,
    displayName: adapter.displayName || adapter.code,
    isDefault: adapter.code === defaultProviderCode,
    capabilities: adapter.capabilities
  }));
}

function clearProvidersForTests() {
  adapters.clear();
  defaultProviderCode = null;
}

module.exports = { registerProvider, getProvider, listProviders, clearProvidersForTests };
