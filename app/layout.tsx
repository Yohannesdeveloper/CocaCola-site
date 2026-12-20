import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Coca-Cola® Signature Series | Scroll-Driven 3D Showcase',
  description:
    'An interactive, 60fps scroll-driven 3D journey through the heritage, craft, and effervescence of Coca-Cola.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark antialiased">
      <head>
        <link rel="preconnect" href="https://res.cloudinary.com" />
        <link rel="dns-prefetch" href="https://res.cloudinary.com" />
        <link
          rel="preload"
          as="image"
          href="https://res.cloudinary.com/icmaprsp/image/upload/v1797769424/coca-cola-poster-v2.webp"
          type="image/webp"
          fetchPriority="high"
        />
      </head>
      <body className="min-h-screen font-sans selection:bg-[#f40009] selection:text-white">
        {children}
      </body>
    </html>
  );
}
