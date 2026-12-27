-- GwG-oriented cash ceiling, configurable per restaurant: the largest cash a
-- single checkout may hand over (all CASH tender lines of that checkout add
-- up). Default 10,000.00 keeps the behaviour introduced with the fixed
-- ceiling; 0 disables the limit. Exactly the configured amount stays allowed.
ALTER TABLE "restaurants" ADD COLUMN "maxCashTenderAmount" DECIMAL(12,2) NOT NULL DEFAULT 10000;
