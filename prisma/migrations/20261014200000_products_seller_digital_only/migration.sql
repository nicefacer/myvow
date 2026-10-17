-- Only MyVow sells physical goods.
--
-- Owner's rule: every user-seller lists DIGITAL products only; MyVow's own
-- listings (sellerUserId NULL) may be physical or digital, with an admin-set
-- shipping charge. src/lib/shop/products.ts already states and enforces this
-- -- isPhysical is hardcoded false on a seller create, and a seller's edit
-- touching isPhysical or shippingCents is a 400 -- so this is the same rule
-- held one layer lower.
--
-- Not redundant: products.isPhysical DEFAULTS TO TRUE, so any future path
-- that inserts a seller row without naming the column (a raw query, a seed,
-- a new route that forgets) creates a physical seller product. Two call
-- sites enforcing an invariant is two call sites that can be bypassed; the
-- constraint cannot be.
--
-- Leaves MyVow's own physical listings untouched: sellerUserId IS NULL
-- satisfies the first branch regardless of isPhysical.
ALTER TABLE "products"
  ADD CONSTRAINT "products_seller_digital_only"
  CHECK ("sellerUserId" IS NULL OR "isPhysical" = false);
