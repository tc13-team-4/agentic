import { GeistSans } from "geist/font/sans";
import "./globals.css";
import { themeScript } from "./theme";

export const metadata = {
  title: "Doxa Hire",
  description: "Recruitment at Doxa",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.className} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
