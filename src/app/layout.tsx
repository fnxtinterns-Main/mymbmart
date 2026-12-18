import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import { WebMcpAgentRegistry } from '@/components/WebMcpAgentRegistry';
import { PageLoader } from '@/components/PageLoader';
import { PwaUpdater } from '@/components/PwaUpdater';
import { VisionThemeProvider } from '@/components/visionos/VisionThemeProvider';

export const metadata: Metadata = {
  metadataBase: new URL("https://mymbmart.com"),
  title: {
    default: "MegaBachatMart | Bachat Bhi. Kamai Bhi. - Shop Smart. Save More.",
    template: "%s | MegaBachatMart",
  },
  description:
    "India's community-driven e-commerce & quick commerce platform. 20-minute grocery delivery from local dark stores, marketplace shopping, 3-tier promoter referral rewards, and rural SHG empowerment in Ranchi.",
  keywords: [
    "MegaBachatMart",
    "mymbmart",
    "quick commerce Ranchi",
    "online grocery shopping",
    "bachat bhi kamai bhi",
    "referral earnings",
    "SHG products",
    "organic food Ranchi",
    "fresh vegetables Ranchi",
  ],
  authors: [{ name: "MegaBachatMart Team", url: "https://mymbmart.com" }],
  creator: "MegaBachatMart",
  publisher: "MegaBachatMart",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  openGraph: {
    title: "MegaBachatMart | Bachat Bhi. Kamai Bhi.",
    description:
      "Shop Smart. Save More. 20-minute grocery delivery from dark stores, savings passbook, and 3-tier promoter team rewards.",
    url: "https://mymbmart.com",
    siteName: "MegaBachatMart",
    locale: "en_IN",
    type: "website",
    images: [
      {
        url: "/images/LOgo.jpeg",
        width: 800,
        height: 600,
        alt: "MegaBachatMart Logo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "MegaBachatMart | Bachat Bhi. Kamai Bhi.",
    description: "Shop Smart. Save More. 20-minute grocery delivery & promoter rewards.",
    images: ["/images/LOgo.jpeg"],
  },
  alternates: {
    canonical: "https://mymbmart.com",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32 48x48", type: "image/x-icon" },
      { url: "/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-96.png", sizes: "96x96", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/icon-96.png",
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "MegaBachatMart",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: "#064E3B",
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://mymbmart.com/#organization",
      "name": "MegaBachatMart",
      "legalName": "MegaBachatMart Technologies Private Limited",
      "url": "https://mymbmart.com",
      "logo": "https://mymbmart.com/images/LOgo.jpeg",
      "image": "https://mymbmart.com/images/LOgo.jpeg",
      "description":
        "India's premier hyperlocal quick-commerce marketplace connecting neighborhood shops, Self-Help Groups (SHGs), and local farmers with 20-minute delivery and 0% partner commissions.",
      "telephone": "+91-651-0000000",
      "email": "support@mymbmart.com",
      "sameAs": [
        "https://twitter.com/mymbmart",
        "https://www.linkedin.com/company/megabachatmart",
        "https://www.instagram.com/megabachatmart",
        "https://www.facebook.com/megabachatmart",
        "https://github.com/fnxtinterns-Main/mymbmart"
      ],
      "contactPoint": {
        "@type": "ContactPoint",
        "telephone": "+91-651-0000000",
        "contactType": "Customer Support",
        "email": "support@mymbmart.com",
        "areaServed": "IN",
        "availableLanguage": ["English", "Hindi"]
      },
      "address": {
        "@type": "PostalAddress",
        "streetAddress": "Main Road, Near Birsa Munda Chowk, Ranchi Central",
        "addressLocality": "Ranchi",
        "addressRegion": "Jharkhand",
        "postalCode": "834001",
        "addressCountry": "IN"
      }
    },
    {
      "@type": "LocalBusiness",
      "@id": "https://mymbmart.com/#localbusiness",
      "name": "MegaBachatMart Central Hub & Dark Store",
      "url": "https://mymbmart.com",
      "logo": "https://mymbmart.com/images/LOgo.jpeg",
      "image": "https://mymbmart.com/images/LOgo.jpeg",
      "description":
        "Hyperlocal 20-minute dark store fulfillment center and merchant partner aggregation hub.",
      "telephone": "+91-651-0000000",
      "currenciesAccepted": "INR",
      "paymentAccepted": "Cash, UPI, Credit Card, Debit Card, Net Banking",
      "priceRange": "₹₹",
      "sameAs": [
        "https://twitter.com/mymbmart",
        "https://www.linkedin.com/company/megabachatmart",
        "https://www.instagram.com/megabachatmart"
      ],
      "address": {
        "@type": "PostalAddress",
        "streetAddress": "Main Road, Ranchi Central Dark Store & Pilot Hub",
        "addressLocality": "Ranchi",
        "addressRegion": "Jharkhand",
        "postalCode": "834001",
        "addressCountry": "IN"
      },
      "geo": {
        "@type": "GeoCoordinates",
        "latitude": 23.3441,
        "longitude": 85.3096
      },
      "openingHoursSpecification": [
        {
          "@type": "OpeningHoursSpecification",
          "dayOfWeek": [
            "Monday",
            "Tuesday",
            "Wednesday",
            "Thursday",
            "Friday",
            "Saturday",
            "Sunday"
          ],
          "opens": "07:00",
          "closes": "23:00"
        }
      ]
    },
    {
      "@type": "OnlineStore",
      "@id": "https://mymbmart.com/#store",
      "name": "MegaBachatMart",
      "url": "https://mymbmart.com",
      "logo": "https://mymbmart.com/images/LOgo.jpeg",
      "image": "https://mymbmart.com/images/LOgo.jpeg",
      "description":
        "Unified quick commerce grocery delivery and marketplace with community savings passbook and promoter referral rewards.",
      "parentOrganization": { "@id": "https://mymbmart.com/#organization" },
      "currenciesAccepted": "INR",
      "paymentAccepted": "Cash, UPI, PhonePe, Debit Card, Net Banking",
      "priceRange": "₹₹",
      "hasOfferCatalog": {
        "@type": "OfferCatalog",
        "name": "Daily Grocery Essentials & SHG Specials",
        "itemListElement": [
          {
            "@type": "Offer",
            "itemOffered": {
              "@type": "Product",
              "name": "Fortune Sunlite Refined Sunflower Oil (1 Litre)",
              "image": "https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=1200",
              "description": "Refined sunflower cooking oil enriched with vitamins A & D.",
              "sku": "MBM-SKU-RCH-KRN-101"
            },
            "price": "138",
            "priceCurrency": "INR",
            "availability": "https://schema.org/InStock",
            "priceValidUntil": "2027-12-31",
            "url": "https://mymbmart.com/shop"
          },
          {
            "@type": "Offer",
            "itemOffered": {
              "@type": "Product",
              "name": "Tata Tea Gold Premium Assam Blended Tea (500 g)",
              "image": "https://images.unsplash.com/photo-1576092768241-dec231879fc3?w=1200",
              "description": "Exquisite blend of Assam CTC teas with long leaves.",
              "sku": "MBM-SKU-RCH-KRN-102"
            },
            "price": "285",
            "priceCurrency": "INR",
            "availability": "https://schema.org/InStock",
            "priceValidUntil": "2027-12-31",
            "url": "https://mymbmart.com/shop"
          },
          {
            "@type": "Offer",
            "itemOffered": {
              "@type": "Product",
              "name": "Aashirvaad Superior MP Sharbati Whole Wheat Atta (5 kg)",
              "image": "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=1200",
              "description": "100% pure whole wheat flour ground from heavy golden grains.",
              "sku": "MBM-SKU-RCH-KRN-103"
            },
            "price": "249",
            "priceCurrency": "INR",
            "availability": "https://schema.org/InStock",
            "priceValidUntil": "2027-12-31",
            "url": "https://mymbmart.com/shop"
          }
        ]
      }
    },
    {
      "@type": "Service",
      "@id": "https://mymbmart.com/#service-quick-commerce",
      "name": "Hyperlocal 20-Minute Quick Commerce Delivery",
      "provider": { "@id": "https://mymbmart.com/#organization" },
      "areaServed": "Ranchi Central & Surrounding Delivery Hubs",
      "description": "Zero emission electric delivery within 20 to 30 minutes from micro dark stores."
    },
    {
      "@type": "FAQPage",
      "@id": "https://mymbmart.com/#faq",
      "mainEntity": [
        {
          "@type": "Question",
          "name": "What is MegaBachatMart?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "MegaBachatMart is a community-first hyperlocal marketplace and quick-commerce network that connects local shops, Self-Help Groups (SHGs), and farmers with 20-minute delivery, 0% commissions, and prosumer savings."
          }
        },
        {
          "@type": "Question",
          "name": "How can shop owners join MegaBachatMart?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Local shops and SHGs can visit partners.mymbmart.com, submit their basic trade documentation, receive verified portal credentials within 24 hours, and start listing products with bulk CSV or instant photo upload."
          }
        },
        {
          "@type": "Question",
          "name": "What payment methods are supported on MegaBachatMart?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "MegaBachatMart accepts instant PhonePe UPI payments, all major UPI apps (Google Pay, Paytm), debit/credit cards, and Cash on Delivery (COD) at the doorstep."
          }
        }
      ]
    },
    {
      "@type": "WebSite",
      "@id": "https://mymbmart.com/#website",
      "url": "https://mymbmart.com",
      "name": "MegaBachatMart",
      "publisher": { "@id": "https://mymbmart.com/#organization" },
      "potentialAction": {
        "@type": "SearchAction",
        "target": "https://mymbmart.com/shop?q={search_term_string}",
        "query-input": "required name=search_term_string"
      }
    }
  ]
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {/* Google Identity Services SDK */}
        <script src="https://accounts.google.com/gsi/client" async defer></script>
        {/* Apple Sign in with Apple JS SDK (Uncomment once Services ID is configured) */}
        {/* <script type="text/javascript" src="https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js" async defer></script> */}
      </head>
      <body className="min-h-screen antialiased selection:bg-brand-orange selection:text-white overflow-x-hidden w-full max-w-full">
        <VisionThemeProvider>
          <Suspense fallback={null}>
            <PageLoader />
          </Suspense>
          <WebMcpAgentRegistry />
          <PwaUpdater />
          {children}
        </VisionThemeProvider>
      </body>
    </html>
  );
}
