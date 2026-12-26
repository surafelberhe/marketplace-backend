// Currency precision is ISO-4217 minor-unit metadata. Markets other than ET remain disabled
// until payment, tax, shipping, settlement and legal readiness has been reviewed.
const currencies = Object.freeze({
  ETB: Object.freeze({ code: "ETB", minorUnits: 2, name: "Ethiopian birr" }),
  USD: Object.freeze({ code: "USD", minorUnits: 2, name: "US dollar" }),
  EUR: Object.freeze({ code: "EUR", minorUnits: 2, name: "Euro" }),
  GBP: Object.freeze({ code: "GBP", minorUnits: 2, name: "Pound sterling" }),
  KES: Object.freeze({ code: "KES", minorUnits: 2, name: "Kenyan shilling" }),
  UGX: Object.freeze({ code: "UGX", minorUnits: 0, name: "Ugandan shilling" }),
  JPY: Object.freeze({ code: "JPY", minorUnits: 0, name: "Japanese yen" }),
  KWD: Object.freeze({ code: "KWD", minorUnits: 3, name: "Kuwaiti dinar" }),
  BHD: Object.freeze({ code: "BHD", minorUnits: 3, name: "Bahraini dinar" })
});

const markets = Object.freeze({
  ET: Object.freeze({ countryCode: "ET", name: "Ethiopia", enabled: true, defaultCurrency: "ETB", locales: ["en-ET", "am-ET"], timeZone: "Africa/Addis_Ababa" }),
  US: Object.freeze({ countryCode: "US", name: "United States", enabled: false, defaultCurrency: "USD", locales: ["en-US"], timeZone: "America/New_York" }),
  GB: Object.freeze({ countryCode: "GB", name: "United Kingdom", enabled: false, defaultCurrency: "GBP", locales: ["en-GB"], timeZone: "Europe/London" }),
  KE: Object.freeze({ countryCode: "KE", name: "Kenya", enabled: false, defaultCurrency: "KES", locales: ["en-KE", "sw-KE"], timeZone: "Africa/Nairobi" }),
  UG: Object.freeze({ countryCode: "UG", name: "Uganda", enabled: false, defaultCurrency: "UGX", locales: ["en-UG"], timeZone: "Africa/Kampala" }),
  JP: Object.freeze({ countryCode: "JP", name: "Japan", enabled: false, defaultCurrency: "JPY", locales: ["ja-JP"], timeZone: "Asia/Tokyo" }),
  KW: Object.freeze({ countryCode: "KW", name: "Kuwait", enabled: false, defaultCurrency: "KWD", locales: ["ar-KW", "en-KW"], timeZone: "Asia/Kuwait" }),
  BH: Object.freeze({ countryCode: "BH", name: "Bahrain", enabled: false, defaultCurrency: "BHD", locales: ["ar-BH", "en-BH"], timeZone: "Asia/Bahrain" })
});

function getCurrency(code) {
  return currencies[String(code || "").toUpperCase()] || null;
}

function getMarket(countryCode) {
  return markets[String(countryCode || "").toUpperCase()] || null;
}

function isMarketEnabled(countryCode) {
  return getMarket(countryCode)?.enabled === true;
}

function isPersistableCurrency(currencyCode) {
  const currency = getCurrency(currencyCode);
  // Monetary columns use Decimal(18,4), covering the listed ISO minor-unit scales.
  return Boolean(currency && currency.minorUnits <= 4);
}

function isTransactionCurrencyEnabled(currencyCode) {
  const currency = getCurrency(currencyCode);
  return Boolean(currency && currency.minorUnits <= 4 && Object.values(markets).some(
    (market) => market.enabled && market.defaultCurrency === currency.code
  ));
}

function validateAmountPrecision(amount, currencyCode) {
  const currency = getCurrency(currencyCode);
  if (!currency) return { valid: false, reason: "UNSUPPORTED_CURRENCY" };
  const text = String(amount);
  const fraction = text.includes(".") ? text.split(".")[1] : "";
  if (fraction.length > currency.minorUnits) {
    return { valid: false, reason: "INVALID_CURRENCY_PRECISION", minorUnits: currency.minorUnits };
  }
  return { valid: true, minorUnits: currency.minorUnits };
}

function formatMoney(amount, currencyCode, locale) {
  const currency = getCurrency(currencyCode);
  if (!currency) throw new RangeError(`Unsupported currency code: ${currencyCode}`);
  const market = Object.values(markets).find((entry) => entry.defaultCurrency === currency.code);
  return new Intl.NumberFormat(locale || market?.locales[0] || "en", {
    style: "currency", currency: currency.code, minimumFractionDigits: currency.minorUnits,
    maximumFractionDigits: currency.minorUnits
  }).format(Number(amount));
}

module.exports = { currencies, markets, getCurrency, getMarket, isMarketEnabled, isPersistableCurrency, isTransactionCurrencyEnabled, validateAmountPrecision, formatMoney };
