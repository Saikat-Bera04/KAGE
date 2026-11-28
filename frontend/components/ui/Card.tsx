import type { CSSProperties, ReactNode } from "react";

export function Card({
  className = "",
  revealIndex,
  style,
  children,
}: {
  className?: string;
  revealIndex?: number;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const mergedStyle: CSSProperties | undefined =
    revealIndex !== undefined
      ? ({ ...style, "--i": revealIndex } as CSSProperties)
      : style;

  return (
    <article
      className={`card ${className}`.trim()}
      data-reveal={revealIndex !== undefined ? "" : undefined}
      style={mergedStyle}
    >
      {children}
    </article>
  );
}
