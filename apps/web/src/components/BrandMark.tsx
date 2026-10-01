export function BrandMark({ className }: { className?: string }) {
  return (
    <img
      src="/branding/crawlpact-icon.webp"
      alt=""
      aria-hidden="true"
      width={155}
      height={155}
      decoding="async"
      className={className}
    />
  );
}
