import { it, expect } from "vitest";
import * as registration from "@/app/api/members/application/route";
import * as cards from "@/app/api/members/card-read/route";
import * as activation from "@/app/api/members/accept/route";
import * as administration from "@/app/api/admin/members/route";
import * as review from "@/app/api/admin/member-applications/route";
it("old sessions cannot upload, register, activate, review or invite", async () => {
  for (const route of [registration, cards, activation, administration, review]) for (const method of [route.GET, route.POST, route.PATCH, route.DELETE]) {
    const response = method(); expect(response.status).toBe(410); expect(await response.json()).toMatchObject({ error: expect.stringContaining("código promocional") });
  }
});
