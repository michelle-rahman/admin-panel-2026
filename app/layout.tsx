import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Non-human Memes Admin",
  description: "Admin panel for generated captions and images, member accounts, prompt chains, and community votes on the non-human memes platform.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
