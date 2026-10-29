import { initBotId } from "botid/client/core";

// Only mutations initiated by shoppers. Payment webhooks, login redirects,
// private order links and staff operations remain outside this challenge.
initBotId({
  protect: [
    "/api/auth/password-reset",
    "/api/guest/session",
    "/api/guest/promotion-verification",
    "/api/orders",
    "/api/orders/zelle-proof",
    "/api/preorder",
    "/api/newsletter",
    "/api/members/card-read",
    "/api/members/application",
  ].map(path => ({ path, method: "POST", advancedOptions: { checkLevel: "basic" as const } })),
});
