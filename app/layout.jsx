import "./globals.css";

export const metadata = { title: "SN.desk | Incident management", description: "Manage ServiceNow incidents." };

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
