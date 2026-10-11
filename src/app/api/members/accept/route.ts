import { membershipRetired } from "@/lib/membershipRetirement";
export const runtime = "nodejs";
export async function POST(_req: Request) { return membershipRetired(); }
