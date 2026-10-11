/** Retired channel. Do not accept cards, create memberships or send invitations. */
export function membershipRetired() {
  return Response.json({ error: "Este programa está cerrado. Utiliza un código promocional en la tienda.", code: "MEMBERSHIP_RETIRED" }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
