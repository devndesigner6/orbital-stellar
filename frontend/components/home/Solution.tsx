import { color, colors, typography } from "@/constants";
import { SectionLabel } from "./SectionLabel";
import { Emphasized } from "./Emphasized";
import { Tex } from "@/components/Tex";

const MONO = "var(--font-mono)";

type Answer = {
  n: string;
  kind: string;
  title: string;
  tag: string;
  tex: string;
  lede: string;
  points: string[];
  accent: string;
};

const ANSWERS: Answer[] = [
  {
    n: "01", kind: "GEOMETRY", title: "Spherical", tag: "USDC / PYUSD",
    tex: "\\sum_i (c-x_i)^2 = R^2",
    lede: "Reserves follow a shifted sphere.",
    points: ["The contract quotes trades from current band reserves", "Only the two traded reserve coordinates change", "Integer arithmetic rounds output down"],
    accent: colors.purple.hex,
  },
  {
    n: "02", kind: "CONCENTRATION", title: "Your depth", tag: "three independent bands",
    tex: "c = f \\cdot \\overline{x}",
    lede: "Choose the band you supply.",
    points: ["Wide, Balanced and Tight use different concentration factors", "Each band maintains its own reserves and LP shares", "LPs redeem a proportional claim including retained swap fees"],
    accent: colors.green.hex,
  },
];

function AnswerCard({ a }: { a: Answer }) {
  return (
    <article className="flex flex-col" style={{ backgroundColor: color.surface1 }}>
      <div
        className="flex items-center justify-between gap-3 px-6 py-4 border-b border-dashed"
        style={{ borderColor: color.borderSubtle }}
      >
        <span
          style={{
            fontFamily: MONO,
            fontSize: "11px",
            letterSpacing: "0.1em",
            color: color.textMuted,
            textTransform: "uppercase",
          }}
        >
          {`// ${a.n} / ${a.kind}`}
        </span>
        <span
          className="text-right"
          style={{
            fontFamily: MONO,
            fontSize: "10px",
            letterSpacing: "0.08em",
            color: a.accent,
            textTransform: "uppercase",
          }}
        >
          {a.tag}
        </span>
      </div>

      <div className="flex flex-col gap-6 px-6 pt-8 pb-8 flex-1">
        <h3
          style={{
            fontFamily: typography.h1.family,
            fontSize: "clamp(34px, 4vw, 52px)",
            lineHeight: "0.98",
            letterSpacing: "-0.04em",
            color: color.textPrimary,
            fontWeight: 400,
          }}
        >
          {a.title}
        </h3>

        <div
          className="px-4 border border-dashed flex items-center justify-center [&_.katex-display]:my-0"
          style={{ borderColor: color.borderSubtle, color: a.accent, fontSize: "19px", height: 60 }}
        >
          <Tex block>{a.tex}</Tex>
        </div>

        <p
          style={{
            fontFamily: typography.h2.family,
            fontSize: "clamp(20px, 2.1vw, 26px)",
            lineHeight: "1.3",
            letterSpacing: "-0.02em",
            color: color.textPrimary,
          }}
        >
          {a.lede}
        </p>

        <ul className="flex flex-col mt-auto pt-2">
          {a.points.map((pt, i) => (
            <li
              key={pt}
              className="grid grid-cols-[20px_1fr] items-baseline gap-3 py-3 border-t border-dashed"
              style={{ borderColor: color.borderSubtle }}
            >
              <span
                style={{
                  fontFamily: MONO,
                  fontSize: "11px",
                  letterSpacing: "0.04em",
                  color: a.accent,
                }}
              >
                {String.fromCharCode(65 + i)}
              </span>
              <span
                style={{
                  fontFamily: typography.p1.family,
                  fontSize: "16px",
                  lineHeight: "1.35",
                  letterSpacing: "-0.01em",
                  color: color.textSecondary,
                }}
              >
                {pt}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

export function Solution() {
  return (
    <section className="mx-6 my-1">
      <SectionLabel border chapter="III" section="02" path="ORBITAL / SOLUTION" />

      <div className="pb-12 pt-20">
        <Emphasized
          size="clamp(40px, 5vw, 72px)"
          lineHeight="1.05"
          letterSpacing="-0.04em"
          fontFamily={typography.h1.family}
          segments={[
            { t: "One curve", v: "on" }, { t: ". Your choice of depth. ", v: "off" },
            { t: "USDC and PYUSD", v: "on" }, { t: " trade against the selected band's reserves. ", v: "off" },
            { t: "Soroban", v: "on" }, { t: " enforces token transfers, share ownership and minimum outputs.", v: "off" },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 gap-1 md:grid-cols-2 mb-24 items-stretch">
        {ANSWERS.map((a) => (
          <AnswerCard key={a.n} a={a} />
        ))}
      </div>
    </section>
  );
}
