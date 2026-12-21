import { GeistSans } from "geist/font/sans";
import "./globals.css";

export const metadata = {
  title: "Doxa Hire",
  description: "Recruitment at Doxa",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.className}>
      <body>{children}</body>
    </html>
  );
}
