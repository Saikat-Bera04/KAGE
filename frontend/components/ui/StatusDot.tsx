export function StatusDot({
  tone = "mint",
  pulse = false,
}: {
  tone?: "mint" | "violet" | "muted";
  pulse?: boolean;
}) {
  const classes = [
    "dot",
    `dot--${tone}`,
    pulse ? "dot--pulse" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return <span className={classes} aria-hidden="true" />;
}
