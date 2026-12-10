import { pageTrackingKey } from "../src/page-tracking.mjs";
import { personalPageAllowed } from "./personal-pages.mjs";

export class ImportError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const denied = "This URL cannot be imported directly. Open a saved HTML file or Safari web archive that contains the page.";
const permalink = "Use a direct link to the article or open a saved webpage.";
const singleTenant = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:pages\.dev|netlify\.app|vercel\.app|readthedocs\.io)$/;
const githubTenant = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\.github\.io$/;
const wikiHost = /^(?!www\.|api\.)(?:simple|[a-z]{2,3}(?:-[a-z0-9]{1,12}){0,2})\.wikipedia\.org$/;
const wikiMobile = /^(simple|[a-z]{2,3}(?:-[a-z0-9]{1,12}){0,2})\.m\.wikipedia\.org$/;
const wikiVariants = /^\/zh-(?:cn|sg|my|tw|hk|mo|hans|hant)\/(.+)$/;
const englishNamespaces = new Set([
  "special", "media", "talk", "user", "wikipedia", "project", "wp", "wt", "file", "image",
  "mediawiki", "template", "help", "category", "portal", "draft", "timedtext", "module",
  "gadget", "gadget definition", "topic", "book", "education program", "mos",
]);
const operational = /(?:^|\/)(?:\.{1,2}[^/]*|admin|wp-admin|wp-json|wp-login\.php|login|log-in|logout|sign-?in|sign-?out|sign-?up|dashboard|oauth2?|auth|account|graphql)(?:\/|$)/i;

function tenantDocument(path, css) {
  if (operational.test(path) || /^\/(?:api|_vercel|cdn-cgi|_next\/(?:data|image)|_|_functions)(?:\/|$)/i.test(path)) return false;
  if (css) return path.endsWith(".css");
  const filename = path.split("/").pop();
  return !filename.includes(".") || /\.(?:html?|xhtml)$/i.test(filename);
}

function mainArticle(title, host) {
  if (!title.trim() || /[%\\?#\u0000-\u001f\u007f]/u.test(title)) return false;
  if (!title.includes(":")) return true;
  // English article titles frequently contain a colon. Reserve the actual
  // English namespace and alias names. Localized namespace aliases vary.
  if (host !== "en.wikipedia.org") return false;
  const prefix = title.split(":", 1)[0].replaceAll("_", " ").trim().toLowerCase();
  if (!prefix || /\s+talk$/.test(prefix)) return false;
  return !englishNamespaces.has(prefix);
}

function allowedPath(host, path, type) {
  const css = type === "css";
  if (wikiHost.test(host)) {
    if (css) return path === "/w/load.php" || (path.startsWith("/w/resources/") && path.endsWith(".css"));
    if (path === "/" || path === "/w/index.php") return true; // Only the public title/revision view is accepted below.
    const name = /^\/wiki\/(.+)$/.exec(path) || (host === "zh.wikipedia.org" && wikiVariants.exec(path));
    return !!name && mainArticle(name[1], host);
  }
  if (css && !path.endsWith(".css")) return false;
  switch (host) {
    case "www.wikipedia.org":
      return path === "/" || (css && path.startsWith("/portal/"));
    case "developer.mozilla.org":
      return path === "/" || /^\/[A-Za-z-]+\/docs\//.test(path) || (css && /^\/(?:static|assets|shared-assets)\//.test(path));
    case "mdn.github.io":
      return true;
    case "www.w3.org":
      return path === "/" || /^\/(?:WAI|TR|Style)(?:\/|$)/.test(path) || (css && path.startsWith("/StyleSheets/"));
    case "www.iana.org":
      if (css) return /^\/(?:_css|css|stylesheets|static\/css)\//.test(path);
      return path === "/" || /^\/(?:help(?:\/[\w-]+)?|domains(?:\/(?:example|reserved|root|idn|arpa|int|root-servers))?|about(?:\/[\w-]+)?|numbers|time-zones|protocols)\/?$/.test(path);
    case "creativecommons.org":
      if (css) return /^\/(?:wp-content\/(?:themes|plugins)|wp-includes\/css|wp-content\/build|cc-legal-tools|assets)\//.test(path);
      return path === "/" || !operational.test(path) && /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?(?:(?:licenses|publicdomain|share-your-work|about|mission|blog)(?:\/|$)|(?:cc-licenses|faq)\/?$|\d{4}\/\d{2}\/\d{2}\/)/i.test(path);
    default:
      if (githubTenant.test(host) || singleTenant.test(host)) return tenantDocument(path, css);
      if (type === "html" && host.endsWith(".wordpress.com") && path === "/index.php") return personalPageAllowed(host, "/", type);
      return personalPageAllowed(host, path, type);
  }
}

// Only these publisher-owned aliases denote the same site. Canonicalize before
// the first GET as well as on every redirect, preserving the article and language.
function publisherHost(host) {
  if (host === "iana.org") return "www.iana.org";
  if (host === "www.creativecommons.org") return "creativecommons.org";
  const desktop = host.replace(wikiMobile, "$1.wikipedia.org");
  return wikiHost.test(desktop) ? desktop : host;
}

const styleParameters = {
  only: /^styles$/,
  modules: /^[A-Za-z0-9_.-]{1,100}(?:[|,][A-Za-z0-9_.-]{1,100}){0,39}$/,
  lang: /^[a-z]{2,12}(?:-[a-z0-9]{1,12}){0,2}$/i,
  skin: /^(?:vector(?:-2022)?|monobook|minerva|timeless|modern|cologneblue)$/,
  debug: /^false$/,
};

function keepQuery(target, path, type) {
  const wiki = wikiHost.test(target.hostname);
  const revision = wiki && type === "html" && path !== "/";
  const index = revision && path === "/w/index.php";
  const wikiStyles = wiki && type === "css" && path === "/w/load.php";
  const wordpressIndex = type === "html" && target.hostname.endsWith(".wordpress.com") &&
    (path === "/" || path === "/index.php");
  const keep = new URLSearchParams();
  for (const [key, value] of target.searchParams) {
    if (pageTrackingKey(key) || /^ref$/i.test(key)) continue;
    const version = type === "css" && /^(?:v|ver|version)$/i.test(key) && /^[\w.-]{1,128}$/.test(value);
    const style = wikiStyles && value.length <= 768 && Object.hasOwn(styleParameters, key) && styleParameters[key].test(value);
    const article = (revision && key === "oldid" && /^[1-9]\d{0,11}$/.test(value)) ||
      (index && key === "title" && value.length <= 255 && mainArticle(value, target.hostname)) ||
      (wordpressIndex && key === "p" && /^[1-9]\d{0,11}$/.test(value));
    if (keep.has(key) || !(version || style || article)) throw new ImportError(403, permalink);
    keep.set(key, value);
  }
  if ((index && !keep.has("title")) || (wordpressIndex && path === "/index.php" && !keep.has("p")) ||
      (wikiStyles && (!keep.has("only") || !keep.has("modules")))) throw new ImportError(403, permalink);
  keep.sort();
  return keep.toString();
}

export function approvedTarget(raw, type, base) {
  if (typeof raw !== "string" || !raw || raw.length > 2048 || /[\\\s\u0000-\u001f\u007f]/u.test(raw)) {
    throw new ImportError(400, "Enter a valid HTTPS URL.");
  }
  let target, path;
  try {
    target = new URL(raw, base);
    path = decodeURIComponent(target.pathname);
  } catch {
    throw new ImportError(400, "Enter a valid HTTPS URL.");
  }
  target.hostname = publisherHost(target.hostname);
  if (target.protocol !== "https:" || target.port || target.username || target.password ||
      /%(?:25|2f|5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(target.pathname) ||
      /[\\?#\u0000-\u001f\u007f]/.test(path) || path.includes("//") ||
      !allowedPath(target.hostname, path, type) || (base && target.origin !== base.origin)) {
    throw new ImportError(403, denied);
  }

  target.search = keepQuery(target, path, type);
  target.hash = "";
  return target;
}

export function approvedPageURL(raw) {
  return approvedTarget(raw, "html");
}
