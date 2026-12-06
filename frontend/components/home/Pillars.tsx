import { color, colors, typography } from "@/constants";
import { SectionLabel } from "./SectionLabel";
import { Emphasized } from "./Emphasized";

type Pillar = {
  n: string;
  tag: string;
  title: string;
  lede: string;
  body: string;
  metric: { value: string; unit: string; caption: string };
  accent: string;
};

const PILLARS: Pillar[] = [
  { n: "01", tag: "EXECUTION", title: "Contract quotes", lede: "Know the output before you sign.", body: "Quotes use the selected band's actual reserves. The transaction enforces your minimum output and a ledger deadline.", metric: { value: "1", unit: "bp", caption: "swap fee, rounded up" }, accent: colors.green.hex },
  { n: "02", tag: "DENSITY", title: "Choose your depth", lede: "Three concentration factors. Separate reserve books.", body: "Wide, Balanced and Tight let LPs select a reserve curve. Fees remain in each band and belong to its share holders.", metric: { value: "3", unit: "bands", caption: "5 / 20 / 100 concentration factors" }, accent: colors.purple.hex },
  { n: "03", tag: "TRANSPARENCY", title: "Verify every step", lede: "Wallet signatures and public Stellar receipts.", body: "Inspect token contracts, reserves and your proportional LP claim. Reflector provides an independent USD reference when a feed is available.", metric: { value: "7", unit: "decimals", caption: "USDC and PYUSD precision" }, accent: colors.yellow.hex },
];

export function Pillars() {
  return (
    <section className="mx-6">
      <SectionLabel border chapter="IV" section="03" path="ORBITAL / PRINCIPLES" />

      <div className="grid grid-cols-12 gap-5 pt-20 pb-12">
        <h2
          className="col-span-12 text-left"
          style={{
            fontFamily: typography.h1.family,
            fontSize: "clamp(44px, 7vw, 76px)",
            lineHeight: "0.9",
            letterSpacing: "-0.05em",
            fontWeight: 400,
            color: color.textPrimary,
          }}
        >
          Principles
        </h2>
      </div>

      <div className="pb-20" style={{ borderColor: color.borderSubtle }}>
        <Emphasized
          size="clamp(22px, 2.4vw, 32px)"
          lineHeight="1.35"
          letterSpacing="-0.025em"
          fontFamily={typography.h2.family}
          maxWidth="58ch"
          segments={[
            { t: "Depth you choose", v: "on" }, { t: ". Quotes you can inspect. ", v: "off" },
            { t: "Transactions you sign", v: "on" }, { t: ". Reserves you can verify on Stellar.", v: "off" },
          ]}
        />
      </div>

      <div className="grid grid-cols-12 gap-5">
        {PILLARS.map((p, i) => {
          const letter = String.fromCharCode(65 + i);
          return (
            <article
              key={p.n}
              className="col-span-12 border-t border-dashed"
              style={{ borderColor: color.borderSubtle }}
            >
              <div
                className="grid grid-cols-12 items-center gap-5 py-3"
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: typography.caption.size,
                  letterSpacing: typography.caption.letterSpacing,
                  color: color.textMuted,
                  textTransform: "uppercase",
                }}
              >
                <span className="col-span-12 md:col-span-2">{`// IV / 03 / ${letter}`}</span>
                <span className="col-span-12 md:col-span-10">{`// PRINCIPLES / ${p.tag}`}</span>

              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-y-10 md:gap-x-10 py-14 md:py-12">
                <div className="md:col-span-2">
                  <span
                    style={{
                       fontFamily: typography.h1.family,
                      fontSize: "clamp(36px, 3.6vw, 40px)",
                      lineHeight: "1.05",
                      letterSpacing: "-0.03em",
                      color: color.textMuted,
                      fontWeight: 400,
                    }}
                  >
                    {letter}
                  </span>
                </div>

                <div className="md:col-span-4">
                  <h3
                    style={{
                      fontFamily: typography.h1.family,
                      fontSize: "clamp(36px, 3.6vw, 40px)",
                      lineHeight: "1.05",
                      letterSpacing: "-0.03em",
                      color: color.textPrimary,
                      fontWeight: 400,
                    }}
                  >
                    {p.title}
                  </h3>
                </div>

                <div className="md:col-span-6 md:col-start-7 grid gap-10 content-start">
                  <p
                    style={{
                       fontFamily: typography.h2.family,
                        fontSize: "clamp(22px, 2.4vw, 32px)",
                        lineHeight: "1.35",

                     color: color.textPrimary,

                    }}
                  >
                    {p.lede} {p.body}
                  </p>

                  <div
                    className="grid grid-cols-12 items-baseline gap-5 pt-6 border-t border-dashed max-w-md"
                    style={{ borderColor: color.borderSubtle }}
                  >
                    <p
                      className="col-span-7"
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: typography.caption.size,
                        lineHeight: typography.caption.lineHeight,
                        letterSpacing: typography.caption.letterSpacing,
                        color: color.textMuted,
                        textTransform: "uppercase",
                      }}
                    >
                      {p.metric.caption}
                    </p>
                    <div className="col-span-5 inline-grid grid-flow-col auto-cols-max items-baseline gap-1.5 whitespace-nowrap justify-self-end">
                      <span
                        style={{
                          fontFamily: typography.h2.family,
                          fontSize: typography.h2.size,
                          lineHeight: "1",
                          letterSpacing: typography.h2.letterSpacing,
                          color: p.accent,
                          fontWeight: 500,
                        }}
                      >
                        {p.metric.value}
                      </span>
                      <span
                        style={{
                          fontFamily: typography.p2.family,
                          fontSize: typography.p2.size,
                          lineHeight: typography.p2.lineHeight,
                          letterSpacing: typography.p2.letterSpacing,
                          color: color.textSecondary,
                        }}
                      >
                        {p.metric.unit}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
        <div
          className=""
          style={{ borderColor: color.borderSubtle }}
        />
      </div>
    </section>
  );
}
