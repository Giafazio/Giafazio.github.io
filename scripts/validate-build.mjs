import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";

import {
  dirname,
  extname,
  join,
  relative,
  resolve,
} from "node:path";

import { fileURLToPath } from "node:url";

const projectRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
);

const distRoot = join(projectRoot, "dist");

const configuredBase =
  `/${
    (process.env.BASE_PATH || "/")
      .replace(/^\/+|\/+$/g, "")
  }/`.replace(/\/+/g, "/");

if (!existsSync(distRoot)) {
  throw new Error(
    "dist/ is missing; run the Astro build first.",
  );
}

function walk(directory) {
  return readdirSync(directory).flatMap(
    (name) => {
      const path = join(directory, name);

      return statSync(path).isDirectory()
        ? walk(path)
        : [path];
    },
  );
}

function targetExists(path) {
  if (
    existsSync(path) &&
    statSync(path).isFile()
  ) {
    return true;
  }

  if (
    existsSync(path) &&
    statSync(path).isDirectory()
  ) {
    return existsSync(
      join(path, "index.html"),
    );
  }

  if (
    !extname(path) &&
    existsSync(`${path}.html`)
  ) {
    return true;
  }

  if (
    !extname(path) &&
    existsSync(join(path, "index.html"))
  ) {
    return true;
  }

  return false;
}

function normalizeOutputPath(path) {
  return path.replaceAll("\\", "/");
}

function collectReferences(html) {
  const references = [];

  const attributePattern =
    /\b(?:href|src)=["']([^"']+)["']/g;

  for (
    const [, reference] of
    html.matchAll(attributePattern)
  ) {
    references.push(reference);
  }

  const srcsetPattern =
    /\bsrcset=["']([^"']+)["']/g;

  for (
    const [, rawSrcset] of
    html.matchAll(srcsetPattern)
  ) {
    if (rawSrcset.startsWith("data:")) {
      continue;
    }

    for (const candidate of rawSrcset.split(",")) {
      const reference =
        candidate.trim().split(/\s+/, 1)[0];

      if (reference) {
        references.push(reference);
      }
    }
  }

  return references;
}

function isExternalReference(reference) {
  return (
    reference.startsWith("#") ||
    reference.startsWith("//") ||
    /^[a-z][a-z0-9+.-]*:/i.test(
      reference,
    )
  );
}

function removeConfiguredBase(reference) {
  if (
    configuredBase === "/" ||
    !reference.startsWith("/")
  ) {
    return reference;
  }

  const baseRoot =
    configuredBase.replace(/\/$/, "");

  if (reference === baseRoot) {
    return "/";
  }

  if (reference.startsWith(configuredBase)) {
    return (
      "/" +
      reference.slice(configuredBase.length)
    );
  }

  return reference;
}

const htmlFiles = walk(distRoot).filter(
  (path) => path.endsWith(".html"),
);

const relativeHtmlPaths = htmlFiles.map(
  (path) =>
    normalizeOutputPath(
      relative(distRoot, path),
    ),
);

const problems = new Set();

for (const htmlFile of htmlFiles) {
  const relativeHtmlFile =
    normalizeOutputPath(
      relative(distRoot, htmlFile),
    );

  const html =
    readFileSync(htmlFile, "utf8");

  if (
    /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i
      .test(html)
  ) {
    problems.add(
      `${relativeHtmlFile} contains a localhost URL`,
    );
  }

  const ids = new Set();

  for (
    const [, id] of
    html.matchAll(/\bid=["']([^"']+)["']/g)
  ) {
    if (ids.has(id)) {
      problems.add(
        `${relativeHtmlFile} contains duplicate id="${id}"`,
      );
    }

    ids.add(id);
  }

  for (
    const rawReference of
    collectReferences(html)
  ) {
    if (
      !rawReference ||
      isExternalReference(rawReference)
    ) {
      continue;
    }

    const encodedReference =
      rawReference.split(/[?#]/, 1)[0];

    if (!encodedReference) {
      continue;
    }

    let cleanReference;

    try {
      cleanReference =
        decodeURI(encodedReference);
    } catch {
      problems.add(
        `${relativeHtmlFile} contains an invalid URL: ${rawReference}`,
      );

      continue;
    }

    if (
      configuredBase !== "/" &&
      cleanReference.startsWith("/")
    ) {
      const baseRoot =
        configuredBase.replace(/\/$/, "");

      const usesConfiguredBase =
        cleanReference === baseRoot ||
        cleanReference.startsWith(
          configuredBase,
        );

      if (!usesConfiguredBase) {
        problems.add(
          `${relativeHtmlFile} bypasses BASE_PATH: ${rawReference}`,
        );
      }
    }

    const localReference =
      removeConfiguredBase(cleanReference);

    const target =
      localReference.startsWith("/")
        ? join(
            distRoot,
            localReference.replace(
              /^\/+/,
              "",
            ),
          )
        : resolve(
            dirname(htmlFile),
            localReference,
          );

    if (!targetExists(target)) {
      problems.add(
        `${relativeHtmlFile} -> ${rawReference}`,
      );
    }
  }
}

const requiredOutputs = [
  "index.html",
  "404.html",
  "acknowledgements/index.html",
  "atlas/index.html",
  "projects/index.html",
  "field-notes/index.html",
  "experiments/index.html",
  "artifacts/index.html",
  "files/fabrizio-caragiulo-cv.pdf",
  "files/crosswords/cruciverba-1.pdf",
  "files/crosswords/cruciverba-2.pdf",
  "files/crosswords/cruciverba-3.pdf",
  "files/thoughts/la-signorina-probabilita.pdf",
];

for (const output of requiredOutputs) {
  if (
    !existsSync(join(distRoot, output))
  ) {
    problems.add(
      `missing required output: ${output}`,
    );
  }
}

const expectedPageGroups = [
  {
    label: "project detail page",
    pattern:
      /^projects\/[^/]+\/index\.html$/,
  },
  {
    label: "project artifact page",
    pattern:
      /^projects\/[^/]+\/[^/]+\/index\.html$/,
  },
  {
    label: "field-note detail page",
    pattern:
      /^field-notes\/[^/]+\/index\.html$/,
  },
  {
    label: "experiment detail page",
    pattern:
      /^experiments\/[^/]+\/index\.html$/,
  },
  {
    label: "standalone artifact page",
    pattern:
      /^artifacts\/[^/]+\/index\.html$/,
  },
];

for (
  const { label, pattern } of
  expectedPageGroups
) {
  if (
    !relativeHtmlPaths.some(
      (path) => pattern.test(path),
    )
  ) {
    problems.add(
      `no ${label} was generated`,
    );
  }
}

// Ogni pagina Collection compare una sola volta nell'Atlas e rimane
// raggiungibile dall'indice Field Notes, senza una seconda route omonima.
const atlasHtml = readFileSync(join(distRoot, "atlas/index.html"), "utf8");
const fieldNotesHtml = readFileSync(join(distRoot, "field-notes/index.html"), "utf8");
for (const path of relativeHtmlPaths.filter(
  (value) => /^field-notes\/[^/]+\/index\.html$/.test(value),
)) {
  const html = readFileSync(join(distRoot, path), "utf8");
  const id = html.match(/data-collection-id=["']([^"']+)["']/)?.[1];
  const slug = path.split("/")[1];
  const href = configuredBase + "field-notes/" + slug + "/";
  if (!id) continue;
  const atlasRows = [...atlasHtml.matchAll(/<li\b[^>]*data-atlas-item[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => tag.includes('data-content-id="' + id + '"'));
  if (atlasRows.length !== 1
    || !atlasRows[0].includes('data-section="field-notes"')
    || !atlasRows[0].includes('data-type="collection"')) {
    problems.add(path + " is not indexed once as a Field Notes Collection");
  }
  if (!fieldNotesHtml.includes('href="' + href + '"')) {
    problems.add(path + " is missing from Field Notes");
  }
}

const forbiddenOutputs = [
  "previews",
  "crow-takeoff-comparison",
  "collections",
  "finished-things",
];

for (const output of forbiddenOutputs) {
  if (
    existsSync(join(distRoot, output))
  ) {
    problems.add(
      `obsolete output was generated: ${output}`,
    );
  }
}

// Canonical e sitemap devono descrivere le stesse pagine pubbliche.
const configuredSite = new URL(process.env.SITE_URL || "https://fabriziocaragiulo.com");
function decodeXml(value) {
  return value.replaceAll("&lt;", "<").replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");
}
function attribute(tag, name) {
  return tag.match(new RegExp('\\b' + name + '=["\']([^"\']*)["\']', 'i'))?.[1];
}
const canonicalPages = new Map();
for (const file of relativeHtmlPaths) {
  const html = readFileSync(join(distRoot, file), "utf8");
  const links = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map(([tag]) => tag).filter(tag => attribute(tag, "rel") === "canonical");
  const isRedirect = [...html.matchAll(/<meta\b[^>]*>/gi)]
    .some(([tag]) => attribute(tag, "http-equiv")?.toLowerCase() === "refresh");
  // Astro genera i propri canonical nei documenti di redirect.
  // Questi documenti non sono pagine da inserire nella sitemap.
  if (isRedirect) continue;
  // Il documento Godot è incorporato in un iframe e non ha un canonical editoriale.
  if (file === "giochi/onorevole/index.html" || file === "404.html" || file.startsWith("previews/")) {
    if (links.length) problems.add(file + " must not declare a canonical URL");
    continue;
  }
  if (links.length !== 1) {
    problems.add(file + " must declare exactly one canonical URL");
    continue;
  }
  const raw = attribute(links[0], "href");
  const path = configuredBase + file.replace(/(?:^|\/)index\.html$/, "/").replace(/^\//, "");
  const expected = new URL(path, configuredSite).href;
  if (!raw || decodeXml(raw) !== expected) {
    problems.add(file + " has an unexpected canonical URL: " + raw);
    continue;
  }
  canonicalPages.set(expected, file);
}
const sitemapFile = join(distRoot, "sitemap.xml");
if (!existsSync(sitemapFile)) {
  problems.add("missing required output: sitemap.xml");
} else {
  const xml = readFileSync(sitemapFile, "utf8");
  if (!xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')) {
    problems.add("sitemap.xml has an invalid namespace");
  }
  const urls = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, url]) => decodeXml(url));
  const sitemapUrls = new Set(urls);
  if (sitemapUrls.size !== urls.length) problems.add("sitemap.xml contains duplicate URLs");
  for (const url of sitemapUrls) {
    if (!canonicalPages.has(url)) problems.add("sitemap.xml includes a noncanonical page: " + url);
  }
  for (const url of canonicalPages.keys()) {
    if (!sitemapUrls.has(url)) problems.add("sitemap.xml is missing a canonical page: " + url);
  }
}

if (problems.size > 0) {
  throw new Error(
    `Build validation failed:\n- ${
      [...problems].join("\n- ")
    }`,
  );
}

console.log(
  [
    `Validated ${htmlFiles.length} HTML pages:`,
    "internal links and assets,",
    "BASE_PATH usage,",
    "required output groups,",
    "duplicate IDs,",
    "local-only URLs, canonical URLs and sitemap are correct.",
  ].join(" "),
);
