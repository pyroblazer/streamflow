import type { Metadata } from "next";
import "./globals.css";
import { NotificationProvider } from "../components/NotificationProvider";

export const metadata: Metadata = {
  title: "StreamFlow Protocol — Real-time Payment Streaming",
  description: "DeFi streaming protocol with automation, indexing and real-time analytics.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <NotificationProvider>
          {children}
        </NotificationProvider>
      </body>
    </html>
  );
}
