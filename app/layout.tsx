import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Header } from "@/components/Header";
import { ReviewProvider } from "@/components/ReviewProvider";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Order Exceptions Agent: pilot demo (sample data)",
  description:
    "AI agent pilot for ecommerce order exceptions: reads Shopify, Amazon, Odoo and carrier data through MCP-style tools, classifies and explains each case with cited evidence, abstains when data conflicts, and drafts actions that only a human can approve.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col overflow-x-hidden bg-slate-50 text-slate-900">
        <Header />
        <div className="border-b border-amber-200 bg-amber-50">
          <p className="mx-auto max-w-[1440px] px-4 py-1.5 text-[11px] text-amber-900 sm:px-6">
            <strong>SAMPLE DATA.</strong> Northwind Goods is fictional; every customer, order and tracking number is synthetic. Tools read mock data; refunds, cancels, reships and messages are simulated and never sent. &quot;Today&quot; is fixed at Dec 15, 2026.
          </p>
        </div>
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6">
          <ReviewProvider>{children}</ReviewProvider>
        </main>
        <footer className="border-t border-slate-200 bg-white">
          <div className="mx-auto flex max-w-[1440px] flex-col gap-1 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <span>Prototype on sample data. Reviewer decisions and the audit log stay in this browser (localStorage).</span>
            <span>
              Built by{" "}
              <a href="https://oleg-berdyshev.vercel.app" className="font-medium text-slate-800 underline underline-offset-2">
                Oleg Berdyshev
              </a>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
