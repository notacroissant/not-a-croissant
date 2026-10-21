import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "Complete your order | Not a Croissant",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default function ManualCompletionLayout({ children }: { children: React.ReactNode }) {
  return children;
}
