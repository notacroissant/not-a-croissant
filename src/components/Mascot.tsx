/**
 * "Not a Croissant" walking-medialuna mascot — the official brand sticker
 * (public/mascot.svg). Square artwork; render at `size` px.
 */
export default function Mascot({ size = 40, title = "Not a Croissant" }: { size?: number; title?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/mascot.svg"
      alt={title}
      width={size}
      height={size}
      style={{ display: "block", objectFit: "contain" }}
      draggable={false}
    />
  );
}
