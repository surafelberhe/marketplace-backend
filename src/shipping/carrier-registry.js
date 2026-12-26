// Carrier adapters are optional. Manual seller fulfillment remains available when no carrier is configured.
const adapters = new Map();
let defaultCarrierCode = null;

function registerCarrier(adapter, options = {}) {
  if (!adapter || typeof adapter.code !== "string" || !/^[a-z0-9_-]{2,50}$/.test(adapter.code) ||
      typeof adapter.createShipment !== "function" || typeof adapter.getTracking !== "function") {
    throw new TypeError("Invalid carrier adapter; createShipment() and getTracking() are required");
  }
  if (adapters.has(adapter.code)) throw new Error(`Carrier ${adapter.code} is already registered`);
  const registered = Object.freeze({ ...adapter });
  adapters.set(adapter.code, registered);
  if (options.default === true || defaultCarrierCode === null) defaultCarrierCode = adapter.code;
  return registered;
}

function getCarrier(code) {
  const selectedCode = code || defaultCarrierCode;
  return selectedCode ? adapters.get(selectedCode) || null : null;
}

function listCarriers() {
  return [...adapters.values()].map(({ code, displayName, capabilities }) => ({
    code, displayName: displayName || code, capabilities: capabilities || {}, isDefault: code === defaultCarrierCode
  }));
}

function clearCarriersForTests() {
  adapters.clear();
  defaultCarrierCode = null;
}

module.exports = { registerCarrier, getCarrier, listCarriers, clearCarriersForTests };
