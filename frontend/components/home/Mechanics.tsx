import { color, typography } from "@/constants";
import { SectionLabel } from "./SectionLabel";
import { Emphasized } from "./Emphasized";
import { Tex } from "@/components/Tex";

const MONO = "var(--font-mono)";

const CARDS = [
  { n: "01", title: "Sphere", lede: "The reserve curve determines output.", tex: "\\sum_i (c-x_i)^2 = R^2", body: "The shifted sphere prices swaps within one band. The contract solves the affected reserve coordinates using integer arithmetic and conservative rounding." },
  { n: "02", title: "Bands", lede: "LPs choose a depeg band.", tex: "b \\in \\{1,\\dots,31\\}", body: "Each of 31 bands pins at its own depeg price, from $0.9999 to full range. Trades cross bands in one call." },
  { n: "03", title: "Settlement", lede: "Soroban verifies and settles the trade.", tex: "y \\ge y_{\\min}", body: "Wallet authorization, minimum output and a ledger deadline protect execution. The 1 bp input fee accrues to in-range bands and LPs claim it with collect." },
] as const;

function MechanicsCard({ card }: { card: typeof CARDS[number] }) {
  return (
    <article
      className="flex flex-col"
      style={{ backgroundColor: color.surface1, minHeight: 320 }}
    >
      <div
        className="px-6 py-4 border-b border-dashed"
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
          {`// ${card.n} / ${card.title.toUpperCase()}`}
        </span>
      </div>

      <div className="flex flex-col gap-5 px-6 pt-8 pb-7">
        <p
          style={{
            fontFamily: typography.h1.family,
            fontSize: "clamp(24px, 2.6vw, 34px)",
            lineHeight: "1.12",
            letterSpacing: "-0.03em",
            color: color.textPrimary,
            fontWeight: 400,
            minHeight: "2.24em",
          }}
        >
          {card.lede}
        </p>

        {/* Formula */}
        <div
          className="px-4 border border-dashed flex items-center justify-center [&_.katex-display]:my-0"
          style={{ borderColor: color.borderSubtle, color: color.accent, fontSize: "18px", height: 56 }}
        >
          <Tex block>{card.tex}</Tex>
        </div>

        <p
          className="flex-1"
          style={{
            fontFamily: typography.p2.family,
            fontSize: typography.p2.size,
            lineHeight: "22px",
            letterSpacing: typography.p2.letterSpacing,
            color: color.textMuted,
          }}
        >
          {card.body}
        </p>
      </div>
    </article>
  );
}

export function Mechanics() {
  return (
    <section className="mx-6 my-1">
      <SectionLabel border chapter="V" section="04" path="ORBITAL / MECHANICS" />

      <div className="pb-12 pt-20">
        <Emphasized
          size="clamp(40px, 5vw, 72px)"
          lineHeight="1.05"
          letterSpacing="-0.04em"
          fontFamily={typography.h1.family}
          segments={[
            { t: "A sphere", v: "on" }, { t: " prices the reserves. ", v: "off" },
            { t: "A band", v: "on" }, { t: " sets the concentration. ", v: "off" },
            { t: "Your wallet", v: "on" }, { t: " authorizes settlement on Soroban.", v: "off" },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 gap-1 md:grid-cols-3 mb-24">
        {CARDS.map((card) => (
          <MechanicsCard key={card.n} card={card} />
        ))}
      </div>
    </section>
  );
}
