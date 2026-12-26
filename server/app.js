import { createServer } from "node:http";
import { loadFiles } from "./files.js";
import { MODELS, readModel } from "./models.js";
import { isValidRef, listJobs, readJob } from "./providers.js";
import { JOB_SOURCES } from "./sources.js";

const LIST_TTL_MS = 15 * 60_000;

// Text recognition and translation run in workers of their own, which need WebAssembly and nothing else.
const WORKER_POLICY =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'";

const WORKERS = ["/vendor/tesseract/worker.min.js", "/vendor/translator/translator-worker.js"];

// The page may only talk to this server, so the CV has no way out of the browser.
export const PAGE_POLICY =
  "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types default";

const HEADERS = {
  "content-security-policy": `${PAGE_POLICY}; frame-ancestors 'none'`,
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "camera=(), geolocation=(), microphone=()",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "cache-control": "no-store",
};

/**
 * @param {{ sources?: typeof JOB_SOURCES, list?: typeof listJobs, read?: typeof readJob }} [options]
 */
export const createApp = async ({
  sources = JOB_SOURCES,
  list = listJobs,
  read = readJob,
} = {}) => {
  const files = await loadFiles();
  const index = files.get("/index.html");
  if (index) files.set("/", index);

  // Public listings only, in memory only, so that repeating a search is kind to the employers.
  /** @type {Map<string, { expires: number, listings: ReturnType<typeof listJobs> }>} */
  const cache = new Map();
  /** @param {string} id */
  const cachedList = (id) => {
    const hit = cache.get(id);
    if (hit && hit.expires > Date.now()) return hit.listings;
    const listings = list(sources[id]);
    cache.set(id, { expires: Date.now() + LIST_TTL_MS, listings });
    listings.catch(() => cache.delete(id));
    return listings;
  };

  /** @param {import('node:http').ServerResponse} response */
  const streamJobs = async (response) => {
    response.writeHead(200, { ...HEADERS, "content-type": "application/x-ndjson; charset=utf-8" });
    await Promise.all(
      Object.keys(sources).map(async (employer) => {
        /** @type {object} */
        let result;
        try {
          result = { employer, listings: await cachedList(employer) };
        } catch {
          result = { employer, error: true };
        }
        response.write(`${JSON.stringify(result)}\n`);
      }),
    );
    response.end();
  };

  return createServer(async (request, response) => {
    /** @param {number} status @param {object} [body] */
    const reply = (status, body = {}) => {
      response.writeHead(status, { ...HEADERS, "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };

    try {
      // Other sites must not reach this server, directly or by pointing a domain at it.
      const host = (request.headers.host ?? "").replace(/:\d+$/, "");
      if (host !== "127.0.0.1" && host !== "localhost") return reply(403);
      const site = request.headers["sec-fetch-site"];
      if (request.method !== "GET") return reply(405);

      const url = new URL(request.url ?? "/", "http://localhost");
      if (url.pathname.startsWith("/api/") && site && site !== "same-origin") return reply(403);

      if (url.pathname === "/api/jobs.ndjson") return await streamJobs(response);

      if (url.pathname === "/api/job") {
        const source = Object.hasOwn(sources, url.searchParams.get("employer") ?? "")
          ? sources[url.searchParams.get("employer") ?? ""]
          : null;
        const ref = url.searchParams.get("ref") ?? "";
        if (!source || !isValidRef(source, ref)) return reply(400);
        try {
          return reply(200, (await read(source, ref)) ?? { open: false });
        } catch {
          return reply(502);
        }
      }

      const model = url.pathname.replace("/vendor/translator/", "");
      if (MODELS.has(model)) {
        const body = await readModel(model);
        response.writeHead(200, {
          ...HEADERS,
          "content-type": "application/octet-stream",
          "content-length": body.length,
        });
        return response.end(body);
      }

      const file = files.get(url.pathname);
      if (!file) return reply(404);
      response.writeHead(200, {
        ...HEADERS,
        ...(WORKERS.includes(url.pathname) && {
          "content-security-policy": WORKER_POLICY,
        }),
        "content-type": file.type,
      });
      response.end(file.body);
    } catch {
      if (response.headersSent) response.destroy();
      else reply(500);
    }
  });
};
