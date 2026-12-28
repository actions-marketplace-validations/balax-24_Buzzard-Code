import os
from typing import Optional
from toolchain.manifest import ToolchainManifest


def get_dockerfile_content(manifest: Optional[ToolchainManifest] = None) -> str:
    """
    Generates the Dockerfile content dynamically based on the toolchain manifest packages.
    """
    return """FROM alpine:latest

# Install core system packages
RUN apk update && apk add --no-cache \\
    bash \\
    curl \\
    nmap \\
    nmap-scripts \\
    python3 \\
    py3-pip \\
    perl \\
    coreutils \\
    iputils \\
    bind-tools \\
    git \\
    jq \\
    openssl \\
    net-tools \\
    grep \\
    sed \\
    gawk \\
    ca-certificates

# Install sqlmap and python security utilities
RUN pip3 install --no-cache-dir --break-system-packages sqlmap || true

# Install the Go-based web tools (ffuf, gobuster, nuclei) as real static binaries from their
# latest releases. Best-effort per tool so a transient download failure does not fail the whole
# image; `buzzard toolchain` verifies afterwards which are genuinely present.
RUN apk add --no-cache --virtual .fetch unzip tar >/dev/null 2>&1; \\
    for repo in ffuf/ffuf OJ/gobuster projectdiscovery/nuclei; do \\
      name=$(basename "$repo"); \\
      url=$(curl -fsSL "https://api.github.com/repos/$repo/releases/latest" \\
            | jq -r '.assets[].browser_download_url' \\
            | grep -iE 'linux_(amd64|x86_64)\\.(tar\\.gz|zip)$' | head -1); \\
      if [ -z "$url" ]; then echo "WARN: no linux asset for $repo"; continue; fi; \\
      ( cd /tmp && rm -rf ex pkg && mkdir ex \\
        && curl -fsSL -o pkg "$url" \\
        && ( case "$url" in *.zip) unzip -oq pkg -d ex;; *) tar xzf pkg -C ex;; esac ) \\
        && f=$(find ex -type f -name "$name" | head -1) \\
        && [ -n "$f" ] && mv "$f" "/usr/local/bin/$name" && chmod +x "/usr/local/bin/$name" \\
        && echo "installed $name" ) || echo "WARN: failed to install $name"; \\
      rm -rf /tmp/ex /tmp/pkg; \\
    done; \\
    apk del .fetch >/dev/null 2>&1 || true

# Bake nuclei's templates into the image. The sandbox runs each scan in a fresh --rm container, so
# templates fetched at runtime never persist; baking them (to the default dir under HOME=/root, which
# the runtime container also uses) is what makes nuclei actually match anything. Best-effort and
# time-bounded so a slow template mirror does not fail the whole image.
RUN if command -v nuclei >/dev/null 2>&1; then \\
      timeout 900 nuclei -ut 2>&1 | tail -3 || echo "WARN: nuclei template update did not complete"; \\
      echo "nuclei templates: $(nuclei -tl 2>/dev/null | wc -l)"; \\
    fi

# Setup workspace
RUN mkdir -p /workspace && chmod 777 /workspace
WORKDIR /workspace

CMD ["sh"]
"""
