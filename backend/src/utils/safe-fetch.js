// Fetching URLs that users supply, without letting them reach private networks (SSRF).
//
// - Only http/https, no embedded credentials.
// - Every address a hostname resolves to is checked at connect time (custom
//   `lookup`), so DNS tricks that resolve to a private IP are refused, and
//   the check runs again on every redirect hop.
// - Requests time out and responses are capped in size.
import dns from "node:dns";
import net from "node:net";
import http from "node:http";
import https from "node:https";

const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 5 * 1024 * 1024;

export class UnsafeUrlError extends Error {
    constructor(message) {
        super(message);
        this.name = "UnsafeUrlError";
        this.statusCode = 400;
    }
}

// Separate lists per family: a single BlockList also matches IPv4 addresses
// against the IPv4-mapped IPv6 rule below, which would block every IPv4 host.
const blockedV4 = new net.BlockList();
const blockedV6 = new net.BlockList();
for (const [address, prefix] of [
    ["0.0.0.0", 8],         // "this" network
    ["10.0.0.0", 8],        // private
    ["100.64.0.0", 10],     // carrier-grade NAT
    ["127.0.0.0", 8],       // loopback
    ["169.254.0.0", 16],    // link-local, incl. cloud metadata (169.254.169.254)
    ["172.16.0.0", 12],     // private
    ["192.0.0.0", 24],      // IETF protocol assignments
    ["192.0.2.0", 24],      // documentation
    ["192.168.0.0", 16],    // private
    ["198.18.0.0", 15],     // benchmarking
    ["198.51.100.0", 24],   // documentation
    ["203.0.113.0", 24],    // documentation
    ["224.0.0.0", 4],       // multicast
    ["240.0.0.0", 4],       // reserved + broadcast
]) blockedV4.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [
    ["::", 128],            // unspecified
    ["::1", 128],           // loopback
    ["::ffff:0:0", 96],     // IPv4-mapped (could wrap a private IPv4)
    ["64:ff9b::", 96],      // NAT64 (could wrap a private IPv4)
    ["100::", 64],          // discard
    ["2001::", 32],         // Teredo
    ["2001:db8::", 32],     // documentation
    ["2002::", 16],         // 6to4 (could wrap a private IPv4)
    ["fc00::", 7],          // unique local
    ["fe80::", 10],         // link-local
    ["ff00::", 8],          // multicast
]) blockedV6.addSubnet(address, prefix, "ipv6");

export function isBlockedAddress(address) {
    const family = net.isIP(address);
    if (family === 4) return blockedV4.check(address, "ipv4");
    if (family === 6) return blockedV6.check(address, "ipv6");
    return true;
}

function hostOf(url) {
    return url.hostname.replace(/^\[|\]$/g, "");
}

// Drop-in replacement for dns.lookup that refuses private addresses.
function safeLookup(hostname, options, callback) {
    if (typeof options === "function") [options, callback] = [{}, options];
    if (typeof options === "number") options = { family: options };

    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) return callback(err);
        if (addresses.length === 0 || addresses.some(a => isBlockedAddress(a.address))) {
            return callback(new UnsafeUrlError(`${hostname} resolves to a private or reserved address`));
        }
        if (options.all) return callback(null, addresses);
        callback(null, addresses[0].address, addresses[0].family);
    });
}

// Synchronous checks only (scheme, credentials, literal IPs, localhost).
export function parsePublicUrl(raw) {
    let url;
    try {
        url = new URL(raw);
    } catch {
        throw new UnsafeUrlError("Invalid URL");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new UnsafeUrlError("Only http and https URLs are allowed");
    }
    if (url.username || url.password) {
        throw new UnsafeUrlError("URLs containing credentials are not allowed");
    }
    const host = hostOf(url).toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost")) {
        throw new UnsafeUrlError("This address is not allowed");
    }
    // Literal IPs never go through `lookup`, so they must be checked here.
    if (net.isIP(host) && isBlockedAddress(host)) {
        throw new UnsafeUrlError("This address is not allowed");
    }
    return url;
}

// Full check including DNS, for validating a URL before saving it.
export async function assertPublicUrl(raw) {
    const url = parsePublicUrl(raw);
    const host = hostOf(url);
    if (!net.isIP(host)) {
        await new Promise((resolve, reject) => {
            safeLookup(host, {}, (err) => {
                if (!err) return resolve();
                reject(err instanceof UnsafeUrlError ? err : new UnsafeUrlError(`Could not resolve ${host}`));
            });
        });
    }
    return url;
}

function requestOnce(url) {
    const client = url.protocol === "https:" ? https : http;

    return new Promise((resolve, reject) => {
        const req = client.get(url, {
            lookup: safeLookup,
            headers: {
                "User-Agent": "FedIn feed fetcher",
                Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5",
            },
        }, (res) => {
            const status = res.statusCode ?? 0;

            if (status >= 300 && status < 400 && res.headers.location) {
                res.resume();
                return resolve({ redirect: res.headers.location });
            }
            if (status < 200 || status >= 300) {
                res.resume();
                return reject(new Error(`Feed responded with HTTP ${status}`));
            }
            if (Number(res.headers["content-length"]) > MAX_BYTES) {
                res.destroy();
                return reject(new Error("Feed is too large"));
            }

            const chunks = [];
            let size = 0;
            res.on("data", (chunk) => {
                size += chunk.length;
                if (size > MAX_BYTES) return res.destroy(new Error("Feed is too large"));
                chunks.push(chunk);
            });
            res.on("end", () => resolve({ body: Buffer.concat(chunks).toString("utf8") }));
            res.on("error", reject);
        });

        // Hard deadline for the whole request, not just idle time.
        const timer = setTimeout(() => req.destroy(new Error("Feed request timed out")), TIMEOUT_MS);
        req.on("close", () => clearTimeout(timer));
        req.on("error", reject);
    });
}

export async function safeFetchText(raw) {
    let url = parsePublicUrl(raw);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const result = await requestOnce(url);
        if (result.redirect === undefined) return result.body;
        url = parsePublicUrl(new URL(result.redirect, url).href);
    }
    throw new UnsafeUrlError("Too many redirects");
}
