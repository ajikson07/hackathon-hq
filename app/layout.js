import "./globals.css";

export const metadata = {
  title: "Hackathon HQ",
  description: "Find hackathons, save the ones you care about, and track deadlines, prizes and submission readiness in one place.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
