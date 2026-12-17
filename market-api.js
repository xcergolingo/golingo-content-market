"use strict";

const MARKET_API = "https://gzob52iqr5.execute-api.us-east-1.amazonaws.com/prod";
const CART_STORAGE_KEY = "golingo_content_market_cart_v1";

function courseKey(id, name) {
  return JSON.stringify([id, name]);
}

class MarketplaceError extends Error {
  constructor(status, code) {
    super(code || "marketplace_unavailable");
    this.status = status;
  }
}

async function postMarket(path, body) {
  const response = await fetch(`${MARKET_API}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => null);
  const payload = typeof data?.body === "string" ? JSON.parse(data.body) : data?.body ?? data;
  const status = Number(data?.statusCode) || response.status;
  if (!response.ok || status >= 400) throw new MarketplaceError(status, payload?.code);
  return payload;
}
