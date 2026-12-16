-- 0004_checkout_recovery — verified abandonment and the one consented reminder.
-- Conversion step 8 (recovery): a checkout the buyer never finished must be
-- verifiable against the payment provider before anyone is reminded, the
-- reminder is shown at most once and only when the buyer explicitly agreed,
-- and anything unverifiable is never contacted. These columns carry that
-- record on the order row itself: remind_consent is the buyer's explicit
-- opt-in (an unticked box on the pricing page adds remind=1 to the checkout
-- link), verified_at/verify_status hold what the provider confirmed, and
-- reminded_at marks the one reminder already served.
ALTER TABLE shipsite_orders ADD COLUMN remind_consent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shipsite_orders ADD COLUMN verified_at TEXT;
ALTER TABLE shipsite_orders ADD COLUMN verify_status TEXT;
ALTER TABLE shipsite_orders ADD COLUMN reminded_at TEXT;
