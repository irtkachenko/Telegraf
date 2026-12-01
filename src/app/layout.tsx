import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import AuthProvider from '@/components/auth/AuthProvider';
import { E2EEProvider } from '@/components/auth/E2EEProvider';
import { CallOverlay } from '@/components/calls/CallOverlay';
import { CallProvider } from '@/components/calls/CallProvider';
import ChatLayoutWrapper from '@/components/layout/ChatLayoutWrapper';
import GlobalCleanup from '@/components/layout/GlobalCleanup';
import Providers from '@/components/Providers';
import Sidebar from '@/components/sidebar/Sidebar';
import { createClient } from '@/lib/supabase/server';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'Telegraf',
  description: 'A modern messaging app',
  // Без <link rel="manifest"> браузер не вважає сайт PWA: зникає іконка встановлення
  // в адресному рядку і не приходить beforeinstallprompt.
  manifest: '/manifest.json',
  applicationName: 'Telegraf',
  appleWebApp: {
    capable: true,
    title: 'Telegraf',
    statusBarStyle: 'black-translucent',
  },
  icons: {
    icon: '/favicon.ico',
    apple: '/icons/ios/180.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#000000',
  // Клавіатура зменшує область сторінки, а не зсуває її вгору (хедер чату лишається на місці).
  interactiveWidget: 'resizes-content',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-black text-white`}
      >
        <Providers>
          <AuthProvider>
            <GlobalCleanup>
              {user ? (
                <E2EEProvider userId={user.id}>
                  <CallProvider userId={user.id}>
                    <ChatLayoutWrapper
                      user={{
                        id: user.id,
                        email: user.email,
                        name:
                          user.user_metadata.full_name ||
                          user.user_metadata.name ||
                          user.email?.split('@')[0],
                        image: user.user_metadata.avatar_url || user.user_metadata.picture,
                      }}
                      sidebar={<Sidebar />}
                    >
                      {children}
                    </ChatLayoutWrapper>
                    <CallOverlay />
                  </CallProvider>
                </E2EEProvider>
              ) : (
                <ChatLayoutWrapper user={null} sidebar={null}>
                  {children}
                </ChatLayoutWrapper>
              )}
            </GlobalCleanup>
          </AuthProvider>
        </Providers>
      </body>
    </html>
  );
}
