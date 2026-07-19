
-- Seed Stripe test-mode price IDs for public paid plans.
-- Idempotent: uses ON CONFLICT on (plan_id, provider, interval, currency).
-- Amounts are in cents.

DO $$
DECLARE
  starter_id UUID;
  pro_id     UUID;
  biz_id     UUID;
BEGIN
  SELECT id INTO starter_id FROM public.billing_plans WHERE code = 'starter';
  SELECT id INTO pro_id     FROM public.billing_plans WHERE code = 'professional';
  SELECT id INTO biz_id     FROM public.billing_plans WHERE code = 'business';

  -- Upsert helper — since we may or may not already have a matching row,
  -- delete-then-insert per (plan_id, provider, interval) is simplest.
  DELETE FROM public.billing_plan_prices
   WHERE provider = 'stripe'
     AND plan_id IN (starter_id, pro_id, biz_id);

  INSERT INTO public.billing_plan_prices
    (plan_id, provider, provider_price_id, currency, interval, unit_amount, status)
  VALUES
    (starter_id, 'stripe', 'price_1Tv15eCcNRtyzb81ZGKctQSV', 'usd', 'month',  4900,  'active'),
    (starter_id, 'stripe', 'price_1Tv1NyCcNRtyzb816bLzAXTG', 'usd', 'year',   49000, 'active'),
    (pro_id,     'stripe', 'price_1Tv16OCcNRtyzb81biy1K6rq', 'usd', 'month',  19900, 'active'),
    (pro_id,     'stripe', 'price_1Tv1OUCcNRtyzb81C8C5Pkb8', 'usd', 'year',   199000,'active'),
    (biz_id,     'stripe', 'price_1Tv1MMCcNRtyzb810SEy9bhL', 'usd', 'month',  59900, 'active'),
    (biz_id,     'stripe', 'price_1Tv1PrCcNRtyzb81WG5YXUmc', 'usd', 'year',   599000,'active');
END $$;
