export function KageLogo({
  inverse = false,
  className,
}: {
  inverse?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      overflow="visible"
      aria-hidden="true"
      className={className}
      style={inverse ? { color: "#000" } : undefined}
    >
      <circle
        cx="10"
        cy="10"
        r="9.2"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeOpacity=".45"
      />
      <circle cx="10" cy="10" r="7" fill="currentColor" />
      <circle cx="12.6" cy="8.2" r="6.2" fill={inverse ? "#fff" : "#000"} />
      <circle cx="17.4" cy="3.4" r="1.15" fill="currentColor" />
    </svg>
  );
}
