import { redirect } from "next/navigation";
/** Old membership links lead to the shop; personal tokens are not forwarded. */
export default function RetiredMembershipPage() { redirect("/app"); }
