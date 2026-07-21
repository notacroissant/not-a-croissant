/** Shimmer placeholder for loading states. */
export default function Skeleton({
  height = 16,
  width = "100%",
  radius = 12,
  style,
}: {
  height?: number | string;
  width?: number | string;
  radius?: number;
  style?: React.CSSProperties;
}) {
  return <div className="skeleton" style={{ height, width, borderRadius: radius, ...style }} />;
}

/** A card-shaped skeleton row (matches product / order cards). */
export function SkeletonCard({ height = 84 }: { height?: number }) {
  return <div className="skeleton" style={{ height, borderRadius: "var(--radius-card)" }} />;
}
