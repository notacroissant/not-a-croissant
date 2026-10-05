import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Tu carnet SOCIO · Not a Croissant', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export default function SocioLayout({ children }: { children: React.ReactNode }) { return children; }
