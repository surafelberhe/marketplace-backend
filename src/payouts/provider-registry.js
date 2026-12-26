// A payout adapter must provide idempotent transfer creation and status lookup.
// Network timeouts are ambiguous: callers must not release reserved funds until the provider
// confirms a terminal FAILED state.
const adapters = new Map();
let defaultProviderCode = null;

function registerPayoutProvider(adapter, options = {}) {
  if (!adapter || typeof adapter.code !== "string" || !/^[a-z0-9_-]{2,50}$/.test(adapter.code) ||
      typeof adapter.createTransfer !== "function" || typeof adapter.getTransferStatus !== "function") {
    throw new TypeError("Invalid payout provider adapter; createTransfer() and getTransferStatus() are required");
  }
  if (adapters.has(adapter.code)) throw new Error(`Payout provider ${adapter.code} is already registered`);
  const registered = Object.freeze({ ...adapter });
  adapters.set(adapter.code, registered);
  if (options.default === true || defaultProviderCode === null) defaultProviderCode = adapter.code;
  return registered;
}

function getPayoutProvider(code) {
  const selectedCode = code || defaultProviderCode;
  return selectedCode ? adapters.get(selectedCode) || null : null;
}

function listPayoutProviders() {
  return [...adapters.values()].map(({ code, displayName, capabilities }) => ({
    code, displayName: displayName || code, capabilities: capabilities || {}, isDefault: code === defaultProviderCode
  }));
}

function clearPayoutProvidersForTests() {
  adapters.clear();
  defaultProviderCode = null;
}

module.exports = { registerPayoutProvider, getPayoutProvider, listPayoutProviders, clearPayoutProvidersForTests };
