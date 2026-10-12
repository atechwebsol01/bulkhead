# Demo video script

Target: **2:45**, hard cap 3:00. Colosseum's data says roughly 88% of winning
submissions included a recorded demo, and a demo that shows a product rather than
describing one is the single highest-leverage artefact in the whole submission.

**Before recording.** This script assumes a funded devnet vault, which requires
`ROADMAP.md` Stage 2.1. If that is not done, use §6, which is honest about what is
and is not on-chain — do not show a mock and let the viewer assume it is live.

---

## 0. One rule

Every claim spoken aloud must be visible on screen at the same moment. If the
voice-over says "the recipient can always withdraw", the frame should be the
recipient withdrawing while the vault is frozen. A demo whose narration outruns its
footage is the most common way a strong project reads as weak.

---

## 1. Cold open — the problem, 0:00–0:20

**Visual.** A Solana explorer page for a wallet that is a team's treasury. Not a
diagram. A real account, real balance, one key.

**Voice-over.** "This is a team's treasury. One key can move all of it. Everyone
knows that's the wrong answer, and the usual fix is a multisig — which is safe, and
which cannot express 'pay this contributor 500 USDC over the next 30 days'. So the
payroll runs from a hot key, next to the multisig."

**On screen.** The balance. The single signer. Hold for two seconds, no music.

---

## 2. The vault, 0:20–0:50

**Visual.** The Bulkhead app. Create a vault against a devnet mint. Point at the
policy editor and change three things: a per-stream cap, a commitment cap, a
30-second timelock. Show the resulting vault page.

**Voice-over.** "Bulkhead holds the treasury in a program-owned vault. Before
anything else happens, the operator commits to a policy: caps, an optional
recipient allow-list, and a timelock. Those limits are set *before* there is
anything worth stealing, which is the only time a limit is worth setting."

**On screen.** The policy values, and the vault's token account address. The point
is that the money is *not* in the operator's wallet.

---

## 3. Create a stream, 0:50–1:15

**Visual.** Create a stream: 1,000 tokens over the timelock window. Show the
transaction confirm. Show the stream appearing as **Pending**. Attempt to withdraw
immediately — the UI shows `TimelockActive`.

**Voice-over.** "A new stream lands in Pending. It cannot earn, and it cannot be
claimed, until the timelock expires — so a stolen key cannot create a stream and
drain it in the same block."

**On screen.** The failed withdrawal and the named error. A named error is worth
more than a success, because it proves a constraint is real rather than narrated.

---

## 4. The containment test, 1:15–1:55 — **this is the section that matters**

**Visual.** Switch to the authority wallet. Try, in order, and let each failure be
readable on screen:

1. Withdraw the whole balance → only the *free* balance moves; the committed 1,000
   stays.
2. Send a payout to a third-party address of the attacker's choosing → no
   instruction exists; the payout destination is owned by the recipient.
3. Unfreeze → `UnauthorizedGuardian`.
4. Rotate the guardian, then unfreeze → `VaultFrozen`.

**Voice-over.** "Now I'm the attacker. I have the authority key. I can take the
uncommitted balance — that's the operator's own money. I cannot touch the money
committed to a live stream, and I cannot send a payout anywhere the program did not
already decide. I cannot lift the freeze, and I cannot replace the guardian to lift
it for me."

**On screen.** Four failures. Then the balance, unchanged for the committed
portion. This 40 seconds is the entire pitch; if the video is cut for time, cut
everything else.

---

## 5. The recipient is never the hostage, 1:55–2:25

**Visual.** With the vault **still frozen**, switch to the recipient wallet.
Withdraw. It succeeds. Show the recipient's balance increasing and the vault's
decreasing by exactly that amount.

**Voice-over.** "Here is the part that separates a firewall from a lock. The vault
is frozen — I just showed that the operator cannot act at all. And the recipient
claims what they have already earned, right now, in this state. Freezing a vault
must never mean freezing wages; the program has no account it could read to stop
this."

**On screen.** The frozen badge still visible in the same frame as the successful
withdrawal. Two facts, one frame.

---

## 6. Close, 2:25–2:45

**Visual.** The repository, scrolled to `docs/`. `THREAT_MODEL.md`,
`INVARIANTS.md`, `AUDIT_SCOPE.md`, `VERIFICATION.md`, `LINES_OF_CODE.md`.

**Voice-over.** "A compromised authority can grief, but cannot steal. The six ways
that is currently false are written down before any auditor had to find them, along
with the tests that are green and the ones that have not been run. That's what we're
asking an audit to attack: 1,841 lines, and an argument that can be checked line by
line."

**On screen.** The docs list, then the repo URL, held to the end.

---

## 6b. Fallback if devnet deployment is not ready

Do **not** substitute a mock and narrate it as live. Record instead:

- §1 unchanged (the problem is real either way).
- §2–3 against the app's mock adapter, with a lower-third that reads
  **"UI running against a mock adapter — program not yet deployed"** on screen for
  the entire section.
- §4 and §5 replaced by the unit-test and oracle output, shown running:
  `cargo test --lib` (17 passed) and `node scripts/verify-math.mjs` (22 passed,
  3 stages), with the honest voice-over: "the program is not deployed yet, so here
  is what is actually verified and what isn't."

A shorter, honest video beats a longer one with an asterisk the viewer discovers
later.

---

## 7. Production notes

- **No music under §4.** The failures are the argument; let them land quietly.
- **Show errors, not just successes.** Every constraint demonstrated is worth more
  than a feature narrated.
- **Real addresses, real explorer links** in the description. A demo that cannot be
  independently re-run is a video, not evidence.
- **Keep the URL on screen for the last 15 seconds** — the video will be watched
  muted at least once.
- **Record at 1080p, browser zoom ≥ 125%.** Judges watch on laptops; a full-screen
  IDE at 100% is unreadable.
