import { validContactPhone } from "./contactPhone";
/** Shared contact constraints; guest sessions still validate on the server. */
export type ContactField = "name" | "email" | "phone";
export function contactErrors(value: unknown, includeIdentity = true): ContactField[] {
  const b = value as Record<string, unknown> | null;
  const name = typeof b?.name === "string" ? b.name.trim() : "";
  const email = typeof b?.email === "string" ? b.email.trim() : "";
  const phone = typeof b?.phone === "string" ? b.phone.trim() : "";
  const errors: ContactField[] = [];
  if (includeIdentity && (name.length < 2 || name.length > 100)) errors.push("name");
  if (includeIdentity && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) errors.push("email");
  if (!validContactPhone(phone)) errors.push("phone");
  return errors;
}

export class ContactValidationError extends Error {
  constructor(public field: ContactField, message: string) { super(message); }
}
