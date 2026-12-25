import type { Metadata } from 'next';
import { POSTER_IMAGE_URL } from '@/lib/videoConfig';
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
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,500;1,600;1,700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <link
          rel="preload"
          as="image"
          href={POSTER_IMAGE_URL}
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
