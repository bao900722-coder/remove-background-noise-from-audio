// Waffo catalog + webhook setup for this site's own store.
//
// Reads the merchant id / private key from the environment — never embeds or
// echoes them. Default (no args) is read-only: introspect the store, list the
// products that carry this site's metadata tags, and read storeWebhooks.
//   node scripts/waffo-catalog.mjs --create      make missing products, publish them
//   node scripts/waffo-catalog.mjs --webhook     make the live webhook when absent
//
// Metadata contract: every product carries shipsite_project_id=<project> and
// shipsite_tier_id=<tier id>, so QA and later runs find this site's own
// products and never reuse another site's. The pricing contract omits intro
// offers, so no trial or first-period coupon is attached.
import { WaffoPancake } from "@waffo/pancake-ts";

const MERCHANT_ID = process.env.WAFFO_MERCHANT_ID ?? "";
const PRIVATE_KEY = process.env.WAFFO_PRIVATE_KEY ?? "";
const STORE_ID = process.env.WAFFO_STORE_ID ?? "";
if (!MERCHANT_ID || !PRIVATE_KEY || !STORE_ID) {
  console.error("WAFFO_MERCHANT_ID / WAFFO_PRIVATE_KEY / WAFFO_STORE_ID must be in the environment");
  process.exit(1);
}

const PROJECT_ID = process.env.WAFFO_PROJECT_ID ?? "prj_1e7cccce-c6a";
const SITE_URL = process.env.WAFFO_SITE_URL ?? "https://audio.yizuolab.com";

// tier id -> catalog row. amount/period fixed by the pricing contract; type
// subscription unless period is null.
const CATALOG = [
  { tier: "creator", name: "Creator", amount: "9.99", period: "month" },
  { tier: "creator-annual", name: "Creator Annual", amount: "99.00", period: "year" },
  { tier: "studio", name: "Studio", amount: "19.99", period: "month" },
  { tier: "studio-annual", name: "Studio Annual", amount: "199.00", period: "year" },
  { tier: "pack-3h", name: "3-Hour Cloud Pack", amount: "12.49", period: null },
];

const client = new WaffoPancake({ merchantId: MERCHANT_ID, privateKey: PRIVATE_KEY });
const mode = process.argv[2] ?? "";

async function listStoreProducts() {
  // One read for the whole store: this site's products carry the metadata tags.
  const q = `query($id: String!) {
    store(id: $id) {
      id
      onetimeProducts(first: 100) { nodes { id name description prices { currency priceInfo { amount } } successUrl metadata status } }
      subscriptionProducts(first: 100) { nodes { id name billingPeriod prices { currency priceInfo { amount } } successUrl metadata status } }
    }
  }`;
  const res = await client.graphql.query({ query: q, variables: { id: STORE_ID } });
  if (res.errors?.length) {
    console.log("GRAPHQL_ERRORS " + JSON.stringify(res.errors));
    return null;
  }
  return res.data?.store ?? null;
}

function tags(metadata) {
  return {
    project: metadata?.shipsite_project_id ?? null,
    tier: metadata?.shipsite_tier_id ?? null,
  };
}

async function inspect() {
  const store = await listStoreProducts();
  if (!store) return;
  const ours = [];
  for (const p of store.onetimeProducts?.nodes ?? []) {
    const t = tags(p.metadata);
    if (t.project === PROJECT_ID) ours.push({ kind: "onetime", tier: t.tier, id: p.id, name: p.name, amount: p.prices?.USD?.priceInfo?.amount, status: p.status });
  }
  for (const p of store.subscriptionProducts?.nodes ?? []) {
    const t = tags(p.metadata);
    if (t.project === PROJECT_ID) ours.push({ kind: "subscription", tier: t.tier, id: p.id, name: p.name, billingPeriod: p.billingPeriod, amount: p.prices?.USD?.priceInfo?.amount, status: p.status });
  }
  console.log("PROJECT_PRODUCTS " + JSON.stringify(ours, null, 1));
}

const WEBHOOK_URL = SITE_URL + "/api/pay/webhook";

async function readWebhooks() {
  const res = await client.graphql.query({
    query: `query($id: String!) { store(id: $id) { id storeWebhooks { id url testMode } } }`,
    variables: { id: STORE_ID },
  });
  if (res.errors?.length) {
    console.log("GRAPHQL_ERRORS " + JSON.stringify(res.errors));
    return;
  }
  console.log("STORE_WEBHOOKS " + JSON.stringify(res.data?.store?.storeWebhooks ?? [], null, 1));
}

async function makeProducts() {
  for (const row of CATALOG) {
    const store = await listStoreProducts();
    if (!store) { console.error("store read failed; stop"); process.exit(1); }
    const existing = [...(store.subscriptionProducts?.nodes ?? []), ...(store.onetimeProducts?.nodes ?? [])].find(
      (p) => p.metadata?.shipsite_project_id === PROJECT_ID && p.metadata?.shipsite_tier_id === row.tier
    );
    if (existing) {
      console.log(`REUSE ${row.tier} -> ${existing.id} (${existing.name}, USD ${existing.prices?.USD?.priceInfo?.amount}, status ${existing.status})`);
      continue;
    }
    const prices = { USD: { amount: row.amount, taxCategory: "saas" } };
    const metadata = { shipsite_project_id: PROJECT_ID, shipsite_tier_id: row.tier };
    const successUrl = SITE_URL + "/api/pay/return";
    let product;
    if (row.period === null) {
      product = await client.onetimeProducts.create({ storeId: STORE_ID, name: row.name, prices, metadata, successUrl });
    } else {
      product = await client.subscriptionProducts.create({ storeId: STORE_ID, name: row.name, billingPeriod: row.period, prices, metadata, successUrl });
    }
    const id = product?.id ?? product?.product?.id;
    console.log(`CREATED ${row.tier} -> ${id}`);
    // The store command's rule: a test version never serves a prod checkout.
    // Publish is one-way test -> production.
    try {
      const pub = row.period === null
        ? await client.onetimeProducts.publish({ id })
        : await client.subscriptionProducts.publish({ id });
      console.log(`PUBLISHED ${row.tier} -> ${JSON.stringify(pub ?? {}).slice(0, 300)}`);
    } catch (err) {
      console.log(`PUBLISH_RESULT ${row.tier} -> ${err?.message ?? String(err)}`);
    }
  }
}

const EVENTS = [
  "order.completed",
  "subscription.activated",
  "subscription.payment_succeeded",
  "subscription.renewed",
  "subscription.recovered",
  "subscription.plan_changed",
  "subscription.canceling",
  "subscription.uncanceled",
  "subscription.canceled",
  "subscription.past_due",
  "refund.succeeded",
  "refund.failed",
  "checkout.completed",
  "checkout.expired",
];

async function makeWebhook() {
  const res = await client.graphql.query({
    query: `query($id: String!) { store(id: $id) { id storeWebhooks { id url testMode } } }`,
    variables: { id: STORE_ID },
  });
  const hooks = res.data?.store?.storeWebhooks ?? [];
  const mine = hooks.find((h) => h.url === WEBHOOK_URL);
  if (mine) {
    console.log(`REUSE_WEBHOOK ${mine.id} testMode=${mine.testMode}`);
    return;
  }
  const created = await client.webhooks.add({ storeId: STORE_ID, channel: "http", url: WEBHOOK_URL, events: EVENTS, testMode: false });
  console.log(`CREATED_WEBHOOK ${JSON.stringify(created ?? {}).slice(0, 400)}`);
}

if (mode === "--create") await makeProducts();
else if (mode === "--webhook") await makeWebhook();
else {
  await inspect();
  await readWebhooks();
}
