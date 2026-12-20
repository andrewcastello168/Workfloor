import "@fontsource-variable/inter";
import "./globals.css";
import "./hq.css";

export const metadata = {
  title: "Workfloor",
  description: "Run local workspace tasks from a live pixel office.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
