# syntax=docker/dockerfile:1
#
# Bulkhead — reproducible build environment.
#
# WHY THIS EXISTS
# ---------------
# An audit is only meaningful if the artefact under review can be rebuilt
# byte-for-byte by the auditor on a machine that is not the author's. A Solana
# build depends on four independently-versioned things — the Rust toolchain, the
# Solana platform tools (which supply the SBF linker and the on-chain sysroot),
# the Anchor CLI, and the crate graph — and "it compiled on my laptop" is not a
# reproducibility argument.
#
# This image pins all four. `target/deploy/bulkhead.so` built here and the same
# artefact built on a reviewer's machine should have the same SHA-256; if they
# do not, that difference is itself worth investigating before the review starts.
#
# Usage:
#   docker build -t bulkhead-build .
#   docker run --rm -v "$PWD:/work" bulkhead-build cargo test --lib
#
#   # extract the program and its IDL
#   docker run --rm -v "$PWD:/work" bulkhead-build anchor build
#   sha256sum target/deploy/bulkhead.so

# ---------------------------------------------------------------------------
# Stage 1: the Solana platform tools, taken from the official image.
# `cargo build-sbf` needs this exact set, and it is the part that is hardest to
# install correctly by hand, so it is copied rather than re-installed.
# ---------------------------------------------------------------------------
FROM solanalabs/solana:v2.1.21 AS solana

# ---------------------------------------------------------------------------
# Stage 2: Rust, pinned to the same channel as rust-toolchain.toml, plus the
# Anchor CLI downloaded from its pinned release rather than built from source
# (building anchor-cli from a tag takes ~10 minutes and adds no assurance).
# ---------------------------------------------------------------------------
FROM rust:1.84.0-bookworm

ARG ANCHOR_VERSION=0.31.1
ARG SOLANA_RELEASE=2.1.21

ENV DEBIAN_FRONTEND=noninteractive \
    CARGO_TERM_COLOR=always \
    RUSTUP_HOME=/usr/local/rustup \
    CARGO_HOME=/usr/local/cargo \
    PATH=/usr/local/cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      build-essential \
      ca-certificates \
      curl \
      git \
      jq \
      libssl-dev \
      libudev-dev \
      pkg-config \
      protobuf-compiler \
      unzip \
 && rm -rf /var/lib/apt/lists/*

# Solana CLI + the SBF build/test toolchain.
COPY --from=solana /usr/local/bin/ /usr/local/bin/
COPY --from=solana /usr/local/sdk/ /usr/local/sdk/
ENV PATH=/usr/local/sdk/sbf/dependencies/bpf-tools/llvm/bin:${PATH}

# Anchor CLI, pinned. Falls back to a source build if the release asset is
# missing for this platform.
RUN set -eux; \
    url="https://github.com/coral-xyz/anchor/releases/download/v${ANCHOR_VERSION}/anchor-${ANCHOR_VERSION}-x86_64-unknown-linux-gnu.tar.gz"; \
    if curl -fsSL "$url" -o /tmp/anchor.tgz; then \
      tar -xzf /tmp/anchor.tgz -C /tmp; \
      find /tmp -name anchor -type f -exec install -m 0755 {} /usr/local/bin/anchor \;; \
    else \
      cargo install --git https://github.com/coral-xyz/anchor --tag "v${ANCHOR_VERSION}" anchor-cli --locked; \
    fi; \
    rm -rf /tmp/anchor*; \
    anchor --version; \
    solana --version; \
    cargo build-sbf --version

WORKDIR /work

# Cargo.lock and .cargo/config.toml are part of the build definition, not
# incidental files, and an earlier revision of this image omitted both:
#
#   - without Cargo.lock, `cargo fetch` re-resolves the graph from scratch, so
#     the image could resolve different crate versions than the committed,
#     reviewed set;
#   - without .cargo/config.toml, the resolver setting that keeps the graph
#     inside the MSRV of the toolchain in this image is absent, which is the
#     exact failure that setting exists to prevent: a routine resolution pulling
#     a manifest that uses `edition2024`, which Rust 1.84 cannot parse.
#
# Copying both makes `--locked` below meaningful. An image that claims
# reproducibility and then re-resolves is worse than one that makes no claim.
COPY rust-toolchain.toml Cargo.toml Cargo.lock Anchor.toml ./
COPY .cargo ./.cargo
COPY programs ./programs

# Warm the crate graph, then prove the thing actually compiles at image-build
# time. A green image is a much stronger statement than a green README — and
# this is also the only place the host unit tests run without the local OpenSSL
# workaround recorded in docs/VERIFICATION.md §5, because this image installs
# libssl-dev above.
RUN cargo fetch --locked \
 && cargo test --manifest-path programs/bulkhead/Cargo.toml --lib --locked

CMD ["anchor", "build"]
