import { KageLogo } from "@/components/ui/KageLogo";
import { BACK_RIBBON, FRONT_RIBBON } from "@/lib/site";

function BackRun({ hidden = false }: { hidden?: boolean }) {
  return (
    <div className="run" aria-hidden={hidden || undefined}>
      {BACK_RIBBON.map((item) => (
        <span key={item} style={{ display: "contents" }}>
          <span>{item}</span>
          <span className="ribbon-sep" aria-hidden="true" />
        </span>
      ))}
    </div>
  );
}

function FrontRun({ hidden = false }: { hidden?: boolean }) {
  return (
    <div className="run" aria-hidden={hidden || undefined}>
      {FRONT_RIBBON.map((item) => (
        <span key={item} style={{ display: "contents" }}>
          <span>{item}</span>
          <span className="ribbon-mark" aria-hidden="true">
            <KageLogo inverse />
          </span>
        </span>
      ))}
    </div>
  );
}

export function Ribbons() {
  return (
    <section className="ribbons" aria-label="Kage highlights">
      <div className="ribbon ribbon--back">
        <div className="track">
          <BackRun />
          <BackRun hidden />
        </div>
      </div>

      <div className="ribbon ribbon--front">
        <div className="track">
          <FrontRun />
          <FrontRun hidden />
        </div>
      </div>
    </section>
  );
}
