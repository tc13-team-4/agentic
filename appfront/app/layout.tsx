import type { Metadata } from "next";
import { Nunito, Petrona } from "next/font/google";
import { DoxaDemoProvider } from "@/lib/workspace/demo-store";
import "./globals.css";

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const petrona = Petrona({
  variable: "--font-petrona",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

export const metadata: Metadata = {
  title: "Doxa Hire",
  description:
    "One place for every recruitment decision: need, search, interviews, final choice.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${nunito.variable} ${petrona.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#FDFDFD] text-[#002150] font-sans">
        <DoxaDemoProvider>{children}</DoxaDemoProvider>
      </body>
    </html>
  );
}
