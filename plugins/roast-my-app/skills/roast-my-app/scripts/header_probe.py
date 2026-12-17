#!/usr/bin/env python3
"""header_probe.py: probe a live URL for security headers and page basics.

Stdlib only (urllib, ssl, argparse, json, re). Fetches the URL, reads
response headers, and pulls the first bytes of the HTML body. Checks:

  security headers
    Content-Security-Policy (CSP)
    Strict-Transport-Security (HSTS)
    X-Content-Type-Options
    X-Frame-Options
    X-XSS-Protection (legacy, informational)
    Referrer-Policy
  page basics (from the first bytes of the body)
    <title> presence and content
    <meta name="description">
    <meta name="viewport">
    https vs http
    redirect chain length

Output: a short human summary, then the marker line
`ROAST_PROBE_JSON:` followed by the full JSON object on stdout, so an
agent can split the machine-readable section.

Exit codes:
  0 = probe completed (even if the site scored poorly)
  1 = URL unreachable / request failed
  2 = bad arguments

Usage:
  python3 header_probe.py <URL>
  python3 header_probe.py https://example.com --timeout 10
"""

import argparse
import json
import re
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

SECURITY_HEADERS = [
    ("Content-Security-Policy", "csp"),
    ("Strict-Transport-Security", "hsts"),
    ("X-Content-Type-Options", "x_content_type_options"),
    ("X-Frame-Options", "x_frame_options"),
    ("X-XSS-Protection", "x_xss_protection"),
    ("Referrer-Policy", "referrer_policy"),
]

DEFAULT_TIMEOUT = 15
DEFAULT_MAX_BYTES = 131072


class ProbeError(Exception):
    pass


def fetch(url, timeout, max_bytes, max_redirects=8):
    """GET the URL, following redirects manually.

    Returns (final_url, headers, body_bytes, redirect_hops, latency_s).
    Raises ProbeError on transport failure. Non-2xx statuses are NOT
    errors: they are facts the agent should score.
    """
    current = url
    hops = 0
    t_start = time.monotonic()
    while True:
        req = urllib.request.Request(
            current, headers={"User-Agent": "Mozilla/5.0 (header-probe/0.1)"})
        ctx = None
        if current.startswith("https://"):
            ctx = ssl.create_default_context()
        t0 = time.monotonic()
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                body = resp.read(max_bytes)
                headers = {k.lower(): v for k, v in resp.headers.items()}
                status = resp.status
                final_url = resp.url
        except urllib.error.HTTPError as e:
            body = e.read(max_bytes)
            headers = {k.lower(): v for k, v in dict(e.headers or {}).items()}
            status = e.code
            final_url = current
        except Exception as e:
            raise ProbeError(f"{current}: {e}")
        latency = time.monotonic() - t_start
        if status in (301, 302, 303, 307, 308):
            location = headers.get("location", "")
            if not location:
                break
            current = urllib.parse.urljoin(current, location)
            hops += 1
            if hops > max_redirects:
                raise ProbeError(f"redirect loop at {current}")
            continue
        return final_url, headers, body, status, hops, latency


def check_headers(headers):
    found = {}
    for name, key in SECURITY_HEADERS:
        value = headers.get(name.lower())
        found[key] = {
            "header": name,
            "present": value is not None,
            "value": (value[:300] if value else None),
        }
    return found


def check_page(body):
    text = body.decode("utf-8", errors="replace")
    title_m = re.search(r"<title[^>]*>(.*?)</title>",
                       text, re.IGNORECASE | re.DOTALL)
    desc_m = re.search(
        r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']*)["\']'
        r'|<meta[^>]+content=["\']([^"\']*)["\'][^>]+name=["\']description["\']',
        text, re.IGNORECASE)
    viewport_m = re.search(r'<meta[^>]+name=["\']viewport["\'][^>]*>',
                           text, re.IGNORECASE)
    desc = None
    if desc_m:
        desc = (desc_m.group(1) or desc_m.group(2) or "").strip()
    return {
        "title": bool(title_m),
        "title_text": (title_m.group(1).strip()[:120] if title_m else None),
        "meta_description": bool(desc),
        "meta_description_len": (len(desc) if desc else 0),
        "viewport_meta": bool(viewport_m),
        "html_detected": bool(re.match(r"\s*<!doctype|<html", text,
                                       re.IGNORECASE)),
    }


def build_report(url, final_url, headers, body, status, hops, latency):
    security = check_headers(headers)
    page = check_page(body)
    present = sum(1 for v in security.values() if v["present"])
    required_missing = [security[k]["header"] for k in
                        ("csp", "hsts", "x_content_type_options",
                         "x_frame_options") if not security[k]["present"]]
    compression = headers.get("content-encoding", "")
    report = {
        "request_url": url,
        "final_url": final_url,
        "http_status": status,
        "https": final_url.startswith("https://"),
        "redirect_hops": hops,
        "latency_seconds": round(latency, 3),
        "body_bytes_sampled": len(body),
        "security_headers": security,
        "security_headers_present_count": present,
        "required_missing": required_missing,
        "page": page,
        "performance_signals": {
            "content_encoding": compression or None,
            "cache_control": headers.get("cache-control") or None,
            "server": headers.get("server") or None,
            "compression_detected": bool(compression),
        },
        "roast_facts": {
            "no_https": not final_url.startswith("https://"),
            "missing_csp": not security["csp"]["present"],
            "missing_hsts": not security["hsts"]["present"],
            "missing_no_sniff": not security["x_content_type_options"]["present"],
            "clickjacking_exposed": not security["x_frame_options"]["present"],
            "no_compression": not compression,
            "no_title": not page["title"],
            "no_meta_description": not page["meta_description"],
            "no_viewport": not page["viewport_meta"],
        },
    }
    return report


def main(argv=None):
    ap = argparse.ArgumentParser(
        description="Probe a live URL for security headers and page basics.")
    ap.add_argument("url", help="http:// or https:// URL to probe")
    ap.add_argument("--timeout", type=int, default=DEFAULT_TIMEOUT,
                    help=f"per-request timeout in seconds (default {DEFAULT_TIMEOUT})")
    ap.add_argument("--max-bytes", type=int, default=DEFAULT_MAX_BYTES,
                    help="how many body bytes to sample for page checks "
                         f"(default {DEFAULT_MAX_BYTES})")
    args = ap.parse_args(argv)

    url = args.url
    if not re.match(r"^https?://", url):
        print(f"error: URL must start with http:// or https:// (got {url!r})",
              file=sys.stderr)
        return 2

    try:
        final_url, headers, body, status, hops, latency = fetch(
            url, timeout=args.timeout, max_bytes=args.max_bytes)
    except ProbeError as e:
        print(f"PROBE FAILED: {e}", file=sys.stderr)
        print("ROAST_PROBE_JSON: " + json.dumps(
            {"error": str(e), "url": url}, indent=2))
        return 1

    report = build_report(url, final_url, headers, body, status, hops, latency)

    miss = report["required_missing"]
    print(f"human: status {status} | https={report['https']} | "
          f"security headers {report['security_headers_present_count']}/6"
          + (f", missing required: {', '.join(miss)}" if miss else "")
          + f" | title={report['page']['title']} "
          f"viewport={report['page']['viewport_meta']}")
    print("ROAST_PROBE_JSON:")
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
