import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AppChat — Comment-to-DM & Revenue Attribution for Mobile Apps",
  description:
    "Open-source Instagram & TikTok DM automation and subscription revenue attribution for mobile apps.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased bg-white text-zinc-950 selection:bg-zinc-900 selection:text-white">
        {children}
      </body>
    </html>
  );
}
