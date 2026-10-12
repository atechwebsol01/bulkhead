# Colosseum submission kit

Copy-paste answers for the Colosseum submission form, plus the pitch video script.

Everything in `⟨angle brackets⟩` is a placeholder — see
`submission/VAULTLINE_APPLICATION.md` §0 for the single list of what to fill in.
Nothing else here needs editing.

---

## 1. Status of this submission, stated first

| Item | State |
|---|---|
| Repository pushed and public | **no — must be done before submitting** |
| Program deployed to any cluster | **no — pre-devnet** |
| Demo video recorded | **no — script at `docs/DEMO_SCRIPT.md`** |
| Pitch video recorded | **no — script at §6 below** |
| Submitted to any other hackathon/grant | **no** — see `docs/PRIOR_WORK_DISCLOSURE.md` |
| Contact details | **placeholders, must be filled** |

Two Colosseum hard disqualifiers are worth naming so they are positively avoided
rather than accidentally tripped:

1. **Two submissions per person/team.** Bulkhead is submitted once, under one name.
2. **Undisclosed prior work.** `docs/PRIOR_WORK_DISCLOSURE.md` is the complete
   inventory: no fork, no prior submission, what is known art, the name change from
   *Keel* to *Bulkhead* and why, and the parts of the project that are not finished.

---

## 2. Project identity

**Project name**

> Bulkhead

**Tagline (≤ 10 words)**

> A Solana treasury vault a stolen key cannot drain.

**One-liner (≤ 25 words)**

> Bulkhead separates custody from spending authority in a Solana treasury: a
> compromised operator key can grief, but cannot steal.

**Category**

> Infrastructure / Developer Tools — treasury and payments infrastructure on Solana.

**Short description (≤ 100 words)**

> Bulkhead is a program-owned treasury vault for Solana teams. Tokens sit in a vault
> the operator cannot unilaterally drain; the operator can only create streams
> bounded by a policy committed in advance — caps, an optional recipient allow-list,
> epoch windows, and a timelock before anything starts earning. If the operator's key
> is compromised, a guardian key that can only stop things freezes the vault.
> Recipients can always withdraw what they have already earned, even while frozen.
> A compromised authority can grief, but cannot steal.

**Long description**

> Use the full "Short description" from `submission/VAULTLINE_APPLICATION.md` §1
> (~120 words). It is already written to be pasted verbatim.

---

## 3. Links

| Field | Value |
|---|---|
| GitHub repository | `⟨REPO URL⟩` |
| Program id | `A5AmddxUojiTuVVnCQxyQAqwHFt3NtnaFkYaVUZ71op1` *(not deployed)* |
| Live demo URL | `⟨DEPLOY URL or "not deployed — see repo">` |
| Demo video (≤ 3 min) | `⟨VIDEO URL⟩` — script: `docs/DEMO_SCRIPT.md` |
| Pitch video (≤ 2 min) | `⟨VIDEO URL⟩` — script: §6 below |
| Docs entry point | `⟨REPO URL⟩/blob/main/docs/AUDIT_SCOPE.md` |

**On the demo video.** Colosseum's own analysis found that ~88% of winning
submissions included a recorded video, and that a demonstration of the live product
outperforms a description of it. `docs/DEMO_SCRIPT.md` is a 2:45 shot list whose
central 40 seconds show a compromised authority failing to steal, and it contains an
explicitly-labelled fallback for the case where devnet deployment is not ready. **Use
the fallback rather than presenting a mock adapter as live** — the asterisk always
gets found.

---

## 4. Tech stack

| Layer | Choice |
|---|---|
| On-chain | Rust 1.84.0, Anchor 0.31.1, Solana crates 2.1.21 — declared with `=`, built `--locked`, against a committed lockfile that names an exact version for every crate in the graph |
| Token programs | SPL Token **and** Token-2022 via `anchor_spl::token_interface` |
| Tests | `solana-bankrun` + `anchor-bankrun` (time travel for vesting/timelock tests), plus 16 host unit tests and an independent JS arithmetic oracle |
| Front end | Next.js 15, React 19, TypeScript 5, Tailwind 4, `@solana/wallet-adapter` |
| Build | `anchor build`, a pinned `Dockerfile`, GitHub Actions |

Dependency provenance, the exact commands, and why pinning is treated as a security
property rather than hygiene: `docs/DEPENDENCY_PINS.md`.

---

## 5. Traction, asked honestly

Colosseum asks for progress, and the honest answer is what belongs in the field.

| Metric | Value |
|---|---|
| Users | **0** |
| TVL | **0** |
| Deployed | **no** |
| Protocol fees collected | **0** |
| Completed program | **yes** — 23 instructions, 1,841 LOC, builds, lints, unit-tests green |
| Third-party audit | **none** — this is what the Vaultline application asks for |

> **Suggested wording:** "Pre-devnet and honest about it. The program is complete —
> 23 instructions, 1,841 lines — and its Rust unit tests, lint gate and independent
> arithmetic oracle all pass, but it has never been deployed, has 0 users and 0 TVL.
> Its 1,540-line integration suite is written and has never been executed because
> the Anchor CLI is not installed on the development machine; `docs/VERIFICATION.md`
> §6 lists everything that has not been run. We would rather state that than let a
> judge find it."

A submission that reports 0 users and states exactly what is verified is more
credible than one that rounds up, and Colosseum's screening order (an automated
first pass, then judges scoring mostly business criteria) rewards submissions that
are legible.

---

## 6. Pitch video script (≤ 2 minutes)

The demo video shows the product. This one argues the thesis. Same rule as the demo:
every spoken claim is on screen when it is spoken.

**0:00–0:15 — The claim.**
Black screen, one line typed on: *"A compromised authority key can grief, but cannot
steal."*
> "Every treasury on Solana is one stolen key away from being empty. Bulkhead is a
> treasury vault where that sentence is false."

**0:15–0:40 — The architecture, in one diagram.**
Vault in the middle. Operator key on the left. Recipient on the right. Guardian at
the top with an arrow pointing only *in*.
> "Tokens live in a program-owned vault. The operator can create payment streams, but
> only inside a policy they committed to *before* there was anything worth taking:
> caps, an allow-list, a timelock. A guardian key can freeze the vault, and can never
> take a token."

**0:40–1:05 — The containment, counted.**
Four numbered items appear one by one as the voice names them.
> "Steal the operator key and here is what you get: the uncommitted balance, which is
> their own money. Not the funds committed to live streams. Not a payout redirected
> to any address you choose — the destination is fixed by the program. Not the freeze,
> which you cannot lift, and not the guardian, which you cannot replace while frozen.
> Grief, yes. Steal, no."

**1:05–1:30 — The part that makes it a firewall and not a lock.**
The recipient withdrawing, with the vault's frozen badge visible in the same frame.
> "And the recipient is never the hostage. The vault is frozen — the operator cannot
> act at all — and the recipient still claims what they have earned. The program has
> no account it could read to stop that."

**1:30–1:55 — Why it can be checked.**
Scrolling `docs/INVARIANTS.md`, then `docs/AUDIT_SCOPE.md` §5.
> "1,841 lines, one program, no off-chain keys. Every guarantee is a numbered,
> falsifiable invariant with a file citation — and the six ways the pitch is
> currently false are written down before an auditor had to find them. That is what
> we're asking to be attacked."

**1:55–2:00 — Close.**
Repo URL, held.
> "Bulkhead. Grief, not theft."

---

## 7. Judge-facing summary, if a form asks "why should this win"

Three answers, in the order Colosseum weights its own criteria:

1. **Execution.** A complete, buildable, lint-clean, unit-tested program against
   exactly-pinned dependencies with a committed lockfile — plus the unglamorous parts
   that are usually missing: a threat model with residuals, numbered invariants, a
   dependency-pin record, and a verification document that opens by telling you what
   it does *not* prove.
2. **Insight.** The category is crowded and the mechanics are not novel. The
   contribution is the inverted threat assumption — treating the operator's own key
   as the adversary and bounding the blast radius — and the discipline of writing
   down where that is currently untrue.
3. **Honesty as strategy.** Zero users, zero TVL, no deployment, one unrun test suite
   and six pre-disclosed limitations. Every one of those is a reason a judge might
   mark the project down, and every one is stated in the submission on purpose. A
   judge who checks will find the claims true, which is worth more than a claim that
   was never checkable.
