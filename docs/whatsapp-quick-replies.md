# WhatsApp quick replies

The staff inbox has a searchable, categorized library of 16 Spanish/English replies. Suggestions prioritize the linked order when present; search looks through every category and ignores accents. Every action inserts text into the existing draft. Sending remains a separate action with the existing ownership, conversation state and 24-hour checks. No agent signature is added.

The language defaults to the customer context, then the linked order, then English. A staff language choice persists for that conversation during the current inbox session, without affecting other conversations. The WhatsApp contact's safe first name personalizes the greeting. Order account names, internal notes and email addresses are not copied into greetings.

Order summaries, status, confirmed dates and payment state use the current linked order. Requested dates and slots are never described as confirmed; cancelled/refunded orders cannot use the date confirmation reply. Ready deliveries are distinguished from orders out for delivery. Paid orders with a balance quote that balance, not the full total; pending payments on unconfirmed dates do not request payment. Zelle receipt copy does not treat proof as verification.

Menu prices come from the existing public `/api/catalog` endpoint when opening the picker. There are no hard-coded price fallbacks and no wholesale prices in messages. Inactive products are omitted, out-of-stock products marked, and unit minimums included. Large catalogs link to the full shop rather than cut a price line. Existing public catalog cache behavior still applies. If loading fails, other replies remain available and staff can retry the catalog or use the shop link.

The picker has a mobile search field, horizontally scrollable category buttons, language controls, message previews and clear reasons when a reply is unavailable. Long text is reviewed in the main composer after insertion. The existing draft is preserved, and replies that would exceed 1600 characters cannot be inserted. Customer requests are not sent while browsing, changing language, searching or selecting a reply.

Validation covers order/payment state, dates, language, current catalog prices, catalog failure/retry, draft limits and actual inbox insertion. Browser checks use synthetic customer/order data and no live message sends.
