import localFont from "next/font/local";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

// Inter, roman only, cut down to Latin. It keeps the whole weight axis and the optical size axis.
const inter = localFont({
  src: [{ path: "./fonts/inter.woff2", weight: "100 900", style: "normal" }],
  variable: "--font-inter",
  display: "swap",
  adjustFontFallback: "Arial",
});

/*
  Runs before first paint. `live` turns the stills into the film, so nothing jumps when the page wakes up.
  Reduced motion, data saver and browsers without WebCodecs or WebGL2 keep the stills. If the page never wakes
  up, the stills come back after 12 seconds; lib/film/stage.js does the same when the player gives up.
*/
const wake = `(function(d){var c=navigator.connection;if(!matchMedia("(prefers-reduced-motion: reduce)").matches&&!(c&&c.saveData)&&"VideoDecoder"in window&&window.WebGL2RenderingContext){d.classList.add("live");setTimeout(function(){window.__film||d.classList.remove("live")},12000)}})(document.documentElement)`;

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://kevincui.me";

const description =
  "Full-stack AI engineer in San Jose, California. A pixel-art film you play by scrolling, one level for each chapter of my work, then the work itself.";

export const metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Kevin Cui · Full-Stack AI Engineer",
    template: "%s · Kevin Cui",
  },
  description,
  applicationName: "Kevin Cui",
  authors: [{ name: "Kevin Cui", url: siteUrl }],
  creator: "Kevin Cui",
  publisher: "Kevin Cui",
  keywords: [
    "Kevin Cui",
    "AI Engineer",
    "Full-stack Engineer",
    "Agent Engineering",
    "Agentic Workflows",
    "RAG",
    "LLM Infrastructure",
    "San Jose",
    "California",
    "Next.js",
    "Portfolio",
  ],
  alternates: { canonical: siteUrl },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: siteUrl,
    siteName: "Kevin Cui",
    title: "Kevin Cui · Full-Stack AI Engineer",
    description,
    images: [
      {
        url: "/og.jpg",
        width: 1200,
        height: 630,
        alt: "Kevin Cui, written large over a pixel-art valley under a blue sky. A man in a linen tunic stands on a grassy hilltop and looks toward an academy below. Full-stack AI engineer in San Jose, California.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Kevin Cui · Full-Stack AI Engineer",
    description,
    creator: "@kevincui_dev",
    images: ["/og.jpg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
};

const personJsonLd = {
  "@context": "https://schema.org",
  "@type": "Person",
  name: "Kevin Cui",
  url: siteUrl,
  jobTitle: "Full-Stack AI Engineer",
  description,
  worksFor: { "@type": "Organization", name: "Janusly", url: "https://janusly.com" },
  alumniOf: { "@type": "CollegeOrUniversity", name: "San Jose State University" },
  image: `${siteUrl}/headshot.png`,
  address: {
    "@type": "PostalAddress",
    addressLocality: "San Jose",
    addressRegion: "CA",
    addressCountry: "US",
  },
  sameAs: [
    "https://github.com/kevincui1034",
    "https://www.linkedin.com/in/kevincui-datascientist/",
    "https://x.com/kevincui_dev",
    "https://www.instagram.com/aku.kevinc/",
    "https://www.tiktok.com/@kevincuidev",
  ],
  email: "mailto:kevincui1034@gmail.com",
};

export const viewport = {
  themeColor: "#0a0a0a",
  colorScheme: "dark",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: wake }} />
      </head>
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(personJsonLd) }} />
        {children}
        <Analytics />
      </body>
    </html>
  );
}
