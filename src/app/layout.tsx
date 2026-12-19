import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KhataFlow — Multi-User GST Billing & Double-Entry Accounting",
  description:
    "Vyapar-style GST billing and inventory powered by Tally-grade double-entry accounting for collaborative teams.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body
        className="min-h-full bg-slate-50 text-slate-900 font-sans"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
