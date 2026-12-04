"""Verify a Semifly public deployment without credentials or writes."""
import argparse
import json
import re
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def check(origin, sha):
    def get(path, expected=200):
        request = Request(origin + path, headers={"Cache-Control": "no-cache"})
        try:
            with urlopen(request, timeout=15) as response:
                status, body = response.status, response.read()
        except HTTPError as error:
            status, body = error.code, error.read()
        if status != expected:
            raise RuntimeError(f"{path}: HTTP {status}, expected {expected}")
        return body

    for path in ("/release.json", "/healthz", "/api/status"):
        data = json.loads(get(path))
        if data.get("source_sha") != sha or data.get("status") != "ok":
            raise RuntimeError(f"{path}: release check failed")
        print(f"{path}: {sha}")
    release = json.loads(get("/release.json"))
    if release.get("runtime_status") != "/api/status" or "inference_enabled" in release:
        raise RuntimeError("static release receipt must point to runtime status")

    html = get("/").decode()
    assets = re.findall(r'<script[^>]+src="([^"]+)"', html)
    docs = [asset for asset in assets if re.search(r'(^|/)docs\.[a-f0-9]+\.js$', asset)]
    if len(docs) != 1:
        raise RuntimeError("expected one versioned API documentation script")
    guidance = get("/" + docs[0].lstrip("/")).decode()
    for phrase in ("OpenAI Chat Completions", "客户端可能收不到该块", "已关联金额不可自助退款"):
        if phrase not in guidance:
            raise RuntimeError(f"public documentation is missing: {phrase}")
    print("Homepage and versioned API guide: OK")

    for path in ("/api/public/auth-methods", "/api/public/official-prices"):
        json.loads(get(path))
        print(f"{path}: OK")
    for path in ("/api/customer-credit/status", "/api/billing/personal", "/api/billing/personal/invoices"):
        get(path, 401)
        print(f"{path}: requires authentication")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sha")
    parser.add_argument("--origin", default="https://semifly.cn")
    args = parser.parse_args()
    check(args.origin.rstrip("/"), args.sha)
