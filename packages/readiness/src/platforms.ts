/**
 * Where to make a change on each platform. Every step comes from the linked provider page, read on
 * the date below. Where a page did not state a step, the text says so instead of guessing.
 */
export const PLATFORM_IDS = [
  "wordpress",
  "shopify",
  "cloudflare",
  "webflow",
  "wix",
  "squarespace",
  "vercel",
  "netlify",
  "astro",
  "nextjs",
  "apache",
  "nginx",
  "custom",
] as const;
export type PlatformId = (typeof PLATFORM_IDS)[number];

export const PLATFORMS_CHECKED_ON = "2026-12-26";

export type PlatformGuide = {
  label: string;
  /** How to edit robots.txt. */
  robots: string[];
  /** How to change noindex and other response headers or page settings. */
  indexing: string[];
  source: { title: string; url: string } | null;
};

const PAGE_SETTING = "Change the page's search setting in your editor, then publish.";

export const PLATFORMS: Record<PlatformId, PlatformGuide> = {
  wordpress: {
    label: "WordPress",
    robots: [
      "Check for a robots.txt file in the site's root folder. If it exists, edit that file.",
      "If it does not exist, WordPress writes the rules itself. Change them with your SEO plugin or the robots_txt filter.",
    ],
    indexing: [
      "Go to Settings, then Reading. Clear “Discourage search engines from indexing this site”.",
      "For one page, change the setting in your SEO plugin.",
    ],
    source: {
      title: "WordPress: Settings Reading screen",
      url: "https://wordpress.org/documentation/article/settings-reading-screen/",
    },
  },
  shopify: {
    label: "Shopify",
    robots: [
      "Save a copy of your current /robots.txt.",
      "In the theme code editor, open the Templates folder and add a file named robots.txt.liquid.",
      "Keep the default rules and add only the groups you need. Compare the result with your copy.",
    ],
    indexing: ["Edit the theme template that adds the robots meta tag for that page type."],
    source: {
      title: "Shopify: Customize robots.txt",
      url: "https://shopify.dev/docs/storefronts/themes/seo/robots-txt",
    },
  },
  cloudflare: {
    label: "Cloudflare",
    robots: [
      "Check whether Cloudflare adds its own section above your rules. It does this when Bot Preference Sync is on and a policy is set to block.",
      "Change the Search, Agent and Training policies there. The new text appears within a few seconds.",
      "Edit your own rules at the origin. Cloudflare does not replace them.",
    ],
    indexing: ["Check for a rule that adds an X-Robots-Tag response header."],
    source: {
      title: "Cloudflare: robots.txt setting",
      url: "https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/",
    },
  },
  webflow: {
    label: "Webflow",
    robots: [
      "Open the site's settings and find the robots.txt field in the search or indexing section. We could not confirm the exact menu path.",
      "Add the rules, save, and publish the site.",
    ],
    indexing: ["Open the page's settings and change its indexing option, then publish."],
    source: {
      title: "Webflow: SEO checklist",
      url: "https://university.webflow.com/resources/checklists/seo-checklist",
    },
  },
  wix: {
    label: "Wix",
    robots: [
      "In your site's dashboard, go to SEO & GEO.",
      "Under Tools and settings, select Robots.txt Editor, then Edit File.",
      "Add your rules at the end of the file and save.",
    ],
    indexing: [PAGE_SETTING],
    source: {
      title: "Wix: Editing your site's robots.txt file",
      url: "https://support.wix.com/en/article/editing-your-sites-robotstxt-file",
    },
  },
  squarespace: {
    label: "Squarespace",
    robots: [
      "Squarespace writes robots.txt for you. You choose between its crawler options instead of editing the file.",
      "Open the crawler settings, change the AI or search option, and save.",
    ],
    indexing: [PAGE_SETTING],
    source: {
      title: "Squarespace: Request that AI models exclude your site",
      url: "https://support.squarespace.com/hc/en-us/articles/360022347072",
    },
  },
  vercel: {
    label: "Vercel",
    robots: [
      "Edit robots.txt in your project, usually in the public folder or as a framework route.",
      "Deploy to production. A preview deployment does not change the live file.",
    ],
    indexing: [
      "Check whether the address is a preview deployment. Vercel adds noindex to those.",
      "For a production page, change the header in your project configuration.",
    ],
    source: {
      title: "Vercel: Response headers",
      url: "https://vercel.com/docs/headers/response-headers",
    },
  },
  netlify: {
    label: "Netlify",
    robots: [
      "Edit robots.txt in the folder that Netlify publishes.",
      "Deploy the site, then open /robots.txt on the live domain.",
    ],
    indexing: ["Remove the X-Robots-Tag rule from the _headers file or netlify.toml, then deploy."],
    source: {
      title: "Netlify: Custom headers",
      url: "https://docs.netlify.com/manage/routing/headers/",
    },
  },
  astro: {
    label: "Astro",
    robots: [
      "Edit public/robots.txt. Astro copies files in public to the site unchanged.",
      "If src/pages/robots.txt.ts exists, edit that file instead, then build and deploy.",
    ],
    indexing: ["Change the robots meta tag in the page's layout, then build and deploy."],
    source: {
      title: "Astro: Project structure",
      url: "https://docs.astro.build/en/basics/project-structure/",
    },
  },
  nextjs: {
    label: "Next.js",
    robots: [
      "Edit app/robots.txt, or the rules returned by app/robots.ts.",
      "Build and deploy, then open /robots.txt on the live domain.",
    ],
    indexing: ["Change the robots value in the page's metadata, then deploy."],
    source: {
      title: "Next.js: robots.txt",
      url: "https://nextjs.org/docs/app/api-reference/file-conventions/metadata/robots",
    },
  },
  apache: {
    label: "Apache",
    robots: ["Edit robots.txt in the site's document root. No restart is needed."],
    indexing: [
      "Find the Header line that sets X-Robots-Tag in the site configuration or .htaccess.",
      "Remove or narrow it. Reload Apache if you changed the main configuration.",
    ],
    source: {
      title: "Apache: mod_headers",
      url: "https://httpd.apache.org/docs/2.4/mod/mod_headers.html",
    },
  },
  nginx: {
    label: "Nginx",
    robots: [
      "Edit robots.txt in the site's root folder.",
      "If the configuration has a location block for /robots.txt, edit that block instead.",
    ],
    indexing: [
      "Find the add_header line that sets X-Robots-Tag, and remove or narrow it.",
      "Test the configuration, then reload Nginx.",
    ],
    source: {
      title: "Nginx: ngx_http_headers_module",
      url: "https://nginx.org/en/docs/http/ngx_http_headers_module.html",
    },
  },
  custom: {
    label: "Other or custom",
    robots: [
      "Find what serves /robots.txt: a file in the web root, your application, or a CDN rule.",
      "Change it there, publish, and clear any cache in front of it.",
    ],
    indexing: ["Look for noindex in the page's HTML and in the X-Robots-Tag response header."],
    source: null,
  },
};
