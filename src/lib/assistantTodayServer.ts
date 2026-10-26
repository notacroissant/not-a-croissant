import "server-only";
import { adminDb } from "./firebase/admin";
import { loadKitchen } from "./kitchenServer";
import { todayFacts } from "./assistantToday";
export async function loadTodayFacts(date: string, uid: string) {
  const db = adminDb();
  const [kitchen, unread, inquiries] = await Promise.all([
    loadKitchen(date, uid, "admin"),
    db.collection("whatsappThreads").where("unread", ">", 0).count().get(),
    db.collection("preorders").where("status", "in", ["new", "contacted"]).count().get(),
  ]);
  return todayFacts(kitchen, unread.data().count, inquiries.data().count);
}
