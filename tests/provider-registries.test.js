const payments = require("../src/payments/provider-registry");
const carriers = require("../src/shipping/carrier-registry");
const payouts = require("../src/payouts/provider-registry");
const markets = require("../src/config/markets");

describe("provider registries", () => {
  afterEach(() => {
    payments.clearProvidersForTests();
    carriers.clearCarriersForTests();
    payouts.clearPayoutProvidersForTests();
  });

  test("supports multiple payment providers and an explicit default", () => {
    const first = { code: "provider_one", createCheckout() {}, verifyWebhook() {}, capabilities: { currencies: ["ETB", "USD"] } };
    const second = { code: "provider_two", createCheckout() {}, verifyWebhook() {} };
    payments.registerProvider(first);
    payments.registerProvider(second, { default: true });
    expect(payments.getProvider().code).toBe("provider_two");
    expect(payments.getProvider("provider_one").capabilities.currencies).toEqual(["ETB", "USD"]);
    expect(payments.getProvider("missing")).toBeNull();
    expect(payments.listProviders()).toHaveLength(2);
  });

  test("rejects duplicate and incomplete payment adapters", () => {
    const adapter = { code: "provider_one", createCheckout() {}, verifyWebhook() {} };
    payments.registerProvider(adapter);
    expect(() => payments.registerProvider(adapter)).toThrow("already registered");
    expect(() => payments.registerProvider({ code: "bad" })).toThrow("Invalid payment provider adapter");
  });

  test("requires idempotent transfer and status lookup methods for payout adapters", () => {
    expect(() => payouts.registerPayoutProvider({ code: "bad", createTransfer() {} })).toThrow("getTransferStatus");
    payouts.registerPayoutProvider({ code: "bank_demo", createTransfer() {}, getTransferStatus() {} });
    expect(payouts.getPayoutProvider().code).toBe("bank_demo");
  });

  test("keeps manual fulfillment possible without a carrier adapter", () => {
    expect(carriers.getCarrier()).toBeNull();
    carriers.registerCarrier({ code: "carrier_demo", createShipment() {}, getTracking() {} });
    expect(carriers.getCarrier().code).toBe("carrier_demo");
  });
});

describe("market configuration", () => {
  test("enables Ethiopia with ETB while keeping expansion markets disabled", () => {
    expect(markets.getMarket("ET")).toMatchObject({ enabled: true, defaultCurrency: "ETB" });
    expect(markets.getMarket("KE")).toMatchObject({ enabled: false, defaultCurrency: "KES" });
  });

  test("validates zero-, two- and three-decimal currencies", () => {
    expect(markets.validateAmountPrecision("100", "JPY").valid).toBe(true);
    expect(markets.validateAmountPrecision("100.01", "JPY").valid).toBe(false);
    expect(markets.validateAmountPrecision("10.123", "KWD").valid).toBe(true);
    expect(markets.validateAmountPrecision("10.1234", "KWD").valid).toBe(false);
    expect(markets.validateAmountPrecision("10.12", "ETB").valid).toBe(true);
    expect(markets.isPersistableCurrency("ETB")).toBe(true);
    expect(markets.isPersistableCurrency("KWD")).toBe(true);
    expect(markets.isTransactionCurrencyEnabled("ETB")).toBe(true);
    expect(markets.isTransactionCurrencyEnabled("USD")).toBe(false);
    expect(markets.isTransactionCurrencyEnabled("KWD")).toBe(false);
  });
});
