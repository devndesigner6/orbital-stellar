import Link from "next/link";
import { Nav } from "@/components/layout/Nav";
import { Footer } from "@/components/layout/Footer";
import { color } from "@/constants";

export default function NotFound() {
  return (
    <>
      <Nav />
      <main className="mx-6 flex min-h-[60vh] flex-col items-start justify-center gap-6 py-24">
        <p className="font-mono text-xs uppercase tracking-widest" style={{ color: color.textMuted }}>404 · Page not found</p>
        <h1 className="text-4xl">This page is not in orbit.</h1>
        <div className="flex gap-2">
          <Link href="/app/swap" className="px-5 py-3 text-sm" style={{ backgroundColor: color.textPrimary, color: color.bg }}>Open the app</Link>
          <Link href="/" className="px-5 py-3 text-sm" style={{ backgroundColor: color.surface2 }}>Home</Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
