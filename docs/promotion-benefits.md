# Editable promotion benefits

One code can combine a fixed or percentage product discount, free delivery and up to ten product gifts. `type: none` creates gifts/delivery without a monetary discount. Legacy fixed/percent/shipping coupons retain their behavior.

The editor exposes dates, paid-product minimum, total quota, per-customer paid-use quota, first-purchase eligibility, pickup/delivery restrictions, product discount scope, maximum product discount and gift product/physical quantity. First-purchase offers allow one benefit before the customer's first confirmed positive payment; unpaid orders do not consume eligibility. Identity-restricted offers require an account with verified email, matching the existing welcome/referral protection. The first-purchase draft template supplies $5 plus one classic and remains paused until explicitly saved and activated.

`gifts` is an array of `{ productId, units }`: `units` means individual physical pieces even for products sold by the dozen. The order server prices purchased lines from its catalog, applies the coupon to paid product totals and then appends zero-priced gift lines. A classic gift has `unit: dozen`, `qty: 1/12`, `giftUnits: 1`, `promotionGift: true`, and zero unit/line prices. It never enables individual retail sales or satisfies paid-cart/delivery minima. Production counts 13 classics for one paid dozen plus one gift. Inventory uses the same catalog quantities and retains single-piece fractions.

The public validation endpoint accepts optional cart/fulfillment details for an accurate preview, and returns actual gift lines and a monetary discount. The checkout invalidates the preview when products, quantities, total, delivery fee or fulfillment change. The order API remains authoritative and ignores any client-supplied gifts or prices.

First-purchase offers use the existing shared welcome reservation and first-payment ledger. Other per-customer quotas use private `promotionCustomerUses` documents keyed by code plus hashed UID/email. Paid uses and live pending reservations serialize in Firestore transactions. Expired preparations are fenced before their quota is reused. Confirmed payments consume a reserved use once; repeated callbacks do not consume again. Failed/cancelled unpaid orders release claims and quota. Refunds keep paid-use and first-purchase history.

The agreed promotion and gift lines are saved with the preparation/order. Replaying that attempt retains the original agreed benefit after the coupon is edited or paused. Final reservation commits the order, stock, capacity, promotion ownership and replay response together. A failed gift stock/capacity check creates no order and releases the benefit. Admin order edits preserve the original zero-priced gifts; cancellation restores their stock once.

The catalog editor and product API retain single-piece stock fractions for dozen products. Saving unrelated product fields does not rewrite an unchanged stock count, so an intervening gift reservation is not overwritten by a stale catalog form.

Gift lines carry no invented retail discount value: `discountCents` records actual money removed from the paid order, and gifts remain explicitly recorded at $0. Production includes their physical quantity. No existing campaign is activated or customer message sent by this change.
