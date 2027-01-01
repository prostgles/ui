import type { webMcpConfigSchema } from "@common/mcp/web.mcp.schema";
import * as ipaddr from "ipaddr.js";
import { lookup } from "node:dns/promises";
import type { LookupFunction } from "node:net";
import type { JSONB } from "prostgles-types";

type WebConfig = JSONB.GetObjectType<typeof webMcpConfigSchema>;

export const createWebAccessPolicy = ({ access }: WebConfig) => {
  const unrestricted = access.mode === "unrestricted";
  const patterns = unrestricted ? [] : access.urls.map(parsePattern);
  const blockedSubnets = unrestricted ? [] : getBlockedSubnets(access);

  return async (target: URL): Promise<LookupFunction> => {
    const host = target.hostname.replace(/\.$/, "");
    const matches = patterns.some((pattern) => {
      if (!pattern) return false;
      const { protocol, hostname, port, matchSubdomains } = pattern;
      return (
        (!protocol || protocol === target.protocol) &&
        (!port || port === effectivePort(target)) &&
        (hostname === "*" ||
          host === hostname ||
          (matchSubdomains && host.endsWith(`.${hostname}`)))
      );
    });
    if (access.mode === "allow" && !matches) {
      throw new Error(
        `Access to ${target.origin} is not allowed by MCP server configuration`,
      );
    }
    if (access.mode === "deny" && matches) {
      throw new Error(
        `Access to ${target.origin} is denied by MCP server configuration`,
      );
    }

    const hostname = getWebHostname(target);
    const addresses = await lookup(hostname, { all: true });
    const [firstAddress] = addresses;
    if (!firstAddress)
      throw new Error(`No IP addresses resolved for ${hostname}`);

    for (const { address } of addresses) {
      const ip = ipaddr.process(address);
      const addressesToCheck = [ip, ...getEmbeddedIPv4Addresses(ip)];
      const blocked = blockedSubnets.find(({ network, prefixLength }) =>
        addressesToCheck.some(
          (candidate) =>
            candidate.kind() === network.kind() &&
            candidate.match(network, prefixLength),
        ),
      );
      if (blocked) {
        throw new Error(
          `Access to ${target.origin} resolves to ${address} which is blocked by MCP server configuration (${blocked.cidr})`,
        );
      }
    }

    /* The connection uses the same DNS answers that passed the policy. */
    return (_hostname, { all }, callback) =>
      all ?
        callback(null, addresses)
      : callback(null, firstAddress.address, firstAddress.family);
  };
};

export const parseWebUrl = (url: string, base?: URL) => {
  const target = new URL(url, base);
  if (target.protocol !== "https:" && target.protocol !== "http:") {
    throw new Error("Web MCP requires an HTTP or HTTPS URL");
  }
  if (target.username || target.password) {
    throw new Error("Web MCP URL must not contain credentials");
  }
  return target;
};

export const getWebHostname = (url: URL) =>
  url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname;

export const effectivePort = (url: URL) =>
  url.port || (url.protocol === "https:" ? "443" : "80");

const parsePattern = (rawPattern: string) => {
  const pattern = rawPattern.trim();
  if (!pattern) return;

  const hasScheme = /^https?:\/\//i.test(pattern);
  const patternUrl = URL.parse(hasScheme ? pattern : `http://${pattern}`);
  const [authority, ...pathParts] = pattern
    .slice(hasScheme ? pattern.indexOf("//") + 2 : 0)
    .split("/");
  if (
    !patternUrl ||
    !authority ||
    pattern.includes("\\") ||
    /\s/.test(authority)
  )
    throw new Error(`Invalid Web MCP URL pattern "${rawPattern}"`);
  if (patternUrl.username || patternUrl.password) {
    throw new Error("Web MCP URL patterns must not contain credentials");
  }
  if (
    pathParts.join("/") ||
    patternUrl.pathname !== "/" ||
    pattern.includes("?") ||
    pattern.includes("#")
  ) {
    throw new Error(
      `Invalid Web MCP URL pattern "${rawPattern}": use scheme, host and port only`,
    );
  }
  const host = patternUrl.hostname.replace(/\.$/, "");
  const wildcard = host.startsWith("*.");
  const hostname = wildcard ? host.slice(2) : host;
  if (!hostname || (host !== "*" && hostname.includes("*"))) {
    throw new Error(
      `Invalid Web MCP URL pattern "${rawPattern}": invalid wildcard hostname`,
    );
  }
  /* URL.port omits an explicitly configured default port. */
  const port = /:\d+$/.test(authority) ? effectivePort(patternUrl) : undefined;
  return {
    protocol: hasScheme ? patternUrl.protocol : undefined,
    hostname,
    port,
    matchSubdomains: hasScheme || wildcard || !port,
  };
};

const getBlockedSubnets = (access: WebConfig["access"]) => [
  ...(access.blockInternalSubnets === false ? [] : builtInSubnets),
  ...(access.internalSubnets ?? [])
    .filter((cidr) => cidr.trim())
    .map(parseSubnet),
];

const parseSubnet = (cidr: string) => {
  try {
    const [network, prefixLength] = ipaddr.parseCIDR(cidr.trim());
    if (
      network instanceof ipaddr.IPv6 &&
      network.isIPv4MappedAddress() &&
      prefixLength >= 96
    ) {
      return {
        cidr,
        network: network.toIPv4Address(),
        prefixLength: prefixLength - 96,
      };
    }
    return { cidr, network, prefixLength };
  } catch {
    throw new Error(
      `Invalid blocked subnet in MCP server configuration: ${cidr}`,
    );
  }
};

/* Configure site-specific NAT64 prefixes in internalSubnets because ipaddr cannot infer them. */
const wellKnownNat64Prefix = ipaddr.IPv6.parseCIDR("64:ff9b::/96");

const getEmbeddedIPv4Addresses = (ip: ipaddr.IPv4 | ipaddr.IPv6) => {
  if (!(ip instanceof ipaddr.IPv6)) return [];
  const bytes = ip.toByteArray();
  switch (ip.range()) {
    case "rfc6052":
      return ip.match(wellKnownNat64Prefix) ?
          [new ipaddr.IPv4(bytes.slice(-4))]
        : [];
    case "6to4":
      return [new ipaddr.IPv4(bytes.slice(2, 6))];
    case "teredo":
      /* Teredo carries the server IPv4 address and the inverted client address. */
      return [
        new ipaddr.IPv4(bytes.slice(4, 8)),
        new ipaddr.IPv4(bytes.slice(-4).map((byte) => byte ^ 0xff)),
      ];
    default:
      return [];
  }
};

const builtInSubnets = [
  "127.0.0.0/8" /* Loopback IPv4 */,
  "::1/128" /* Loopback IPv6 */,

  /* RFC1918 private ranges */
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",

  /* Carrier-grade NAT */
  "100.64.0.0/10",

  /* Link-local */
  "169.254.0.0/16",
  "fe80::/10",

  /* Unique local IPv6 */
  "fc00::/7",

  /* Deprecated site-local IPv6 */
  "fec0::/10",

  /* RFC 8215 reserves this whole range for local translation with variable prefix lengths. */
  "64:ff9b:1::/48",

  /* Multicast */
  "224.0.0.0/4",
  "ff00::/8",

  /* Reserved / unspecified */
  "0.0.0.0/8",
  "240.0.0.0/4",
  "::/128",

  /* Benchmarking / documentation */
  "192.0.2.0/24",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "2001:db8::/32",
].map(parseSubnet);
