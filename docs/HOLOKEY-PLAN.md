# HoloKey — the plan

**The ruling (Joseph, main chat, 2026-12-27 00:29 MST): "Rule it: one app,
Jetson vault, temporary access."**

This plan is written on that spine. It closes the question the
2026-12-26 inventory left open — *which vault is "the HoloKey app"* —
by the ruling's own shape: **both, as tiers of one app, behind one
door, housed on the Jetson.** Any house document still carrying that
question as open is superseded by this plan.

Prior art: `INVENTORY-AND-PLAN.md` (the 2026-12-26 inventory of the two
existing vaults, the bridge, and the Jetson instance, from the code at
HoloScript main `3af69dfb` and a firsthand look at the Jetson) — a house
record held by Harbor, not a file in this repo. This plan names what
gets built and in what order; the inventory is its evidence.

## 1. One app, one door

HoloKey is a single app with a single face. Every device, service, and
agent box asks the same way and gets the same receipt shape, regardless
of which tier answers:

- **Ask by pointer.** A borrower names a key by owner + name. Values
  are never part of the ask, the record, or the receipt.
- **One receipt shape.** Every grant, draw, and revocation produces a
  receipt of one form: who borrowed, which key by pointer, what scope,
  when it expires, and its id — the id is what a revocation names.
- **One door, physically.** The door is the Jetson's HoloKey service:
  the resolver path services already use (`holokey-resolver.ts` and its
  sources), fronted as the app's single entry. A caller does not choose
  a tier and does not know which tier answered.

## 2. Two tiers behind the door

The tiers are custody tiers of the one app. They are **not merged into
one store** — their guarantees differ, and the difference is the point.

- **Device tier — holokeyd (TPM-bound).** Key material bound to the
  Jetson's TPM; it never leaves the device; the device decrypts on
  request. For keys that belong to the Jetson itself. (Running since
  2026-10-23 as its own system user, unix sockets on-device, SSH
  fixed-command access for remote callers, versioned installs with a
  rollback timer.)
- **Store tier — the secrets-broker vault (KEK-encrypted).**
  `@holoscript/secrets-broker`'s vault: each secret encrypted under its
  own DEK, each DEK wrapped under a master KEK; the store holds only
  ciphertext. The Jetson's instance is `holokey-pg` (Postgres 16,
  localhost :5433): **89 encrypted secrets, 5 owners** at inventory.
  For keys services and nodes resolve at runtime.

Resolution order behind the door stays as built: store tier →
`process.env` fallback for the named secret → device tier as last
resort, per `holokeyd-source.ts` and `service-secret-resolver.ts`. The
env step is a fallback of convenience, not a custody tier: a secret
resolved from env is held by the process, not by a vault. The door's
job is that no caller manages this order itself.

## 3. The Jetson is the house vault

The house's keys live on the Jetson. Cloud deployments (the Railway
HoloMesh service) are *borrowers*, not vaults: they hold pointers and
draw through the door over the house's authenticated channel. The
October arrangement — production KEK sealed in platform variables for
the cloud instance of the store tier — is grandfathered as the cloud
borrower's bootstrap, and is named here as the exception it is; new
custody goes to the Jetson, and the plan's direction is to retire the
exception as the door's remote-draw path lands (step 3 below).

Standing protections carried into the plan: HoloKey's port on the
Jetson never moves for another product's convenience (the December
Studio ruling); the Jetson backup is the vault's floor, not its copy —
a key's only home is the vault, per §5.

**The production shape (Joseph's framing, 2026-12-27): "in production
a house unit and car can be vaults and the android, a user."** A vault
is stationary hardware with a hardware root — the Jetson today; in
production, a house unit and a car are vaults of the same class: key
material sealed in the device, answering borrows under §4, never
exporting keys. The vault class is defined by the root and the
station, not by the Jetson specifically; the Jetson is this house's
first instance of it. What is *not* a vault matters as much — and
Joseph extended the point the same night: "Not just a phone but a
robot." Everything that moves and acts is a user of the vault, never
a vault itself; §4 states the borrower class and its consequences.

**The car vault is a safe-class vault, with an emergency burn**
(Joseph, 2026-12-27: "For cars we can do like a car safe with
emergency burn"). A vault that travels in the world — the car —
carries a risk the house unit does not: it can be taken. So the car
vault holds the safe's last property: on the named emergency
conditions it **destroys its own key material irreversibly**. A
burned vault yields nothing to anyone — not to a thief, not to a
towing yard, not to a warrant served on the metal. The burn is this
model's one irreversible act, and its triggers are designed to that
standard. The design questions are carried as open items in §7 —
who may order a burn, the false-trigger guard, and recovery — with
one point already settled by the framing: recovery after a burn runs
through a peer vault (the house unit re-seeds a replacement), so the
burn is fatal to the attacker and survivable for the owner, because
vaults stand behind each other (§7).

## 4. Temporary credential access is the access model

**Nobody holds keys. Borrowers borrow.**

A user, a device, or an agent box that needs a key receives a
*temporary credential* with four properties, all four, every time:

1. **Named per borrower.** The credential says who holds it. Shared or
   anonymous credentials do not exist in this model.
2. **Scoped to the purpose.** It draws the named keys, for the named
   operation, and nothing else.
3. **Short-lived.** It expires on its own; renewal is a new act with a
   new receipt, not a silent extension.
4. **Revocable in one act.** One revocation, naming the credential's
   receipt id, kills it — durably, so the revocation survives restarts
   and is honored by every path that would accept the credential.

**Users move; vaults stay home.** Under Joseph's production framing
(§3, extended 2026-12-27: "Not just a phone but a robot"), the
borrower class is everything that moves and acts — **phones, robots,
and agent boxes** — and none of them is a vault. A phone borrows
temporary credentials like any other user and holds no key material
of its own; the consequence is the model's proof of worth: **a lost
phone holds no keys** — its borrows are revoked in one act each, and
nothing is stolen with the device. A robot borrows the same way,
scoped by the model's own grammar: named for that robot, scoped to
the job it is on, expiring when the job ends, revocable mid-job in
one act — so a robot carries exactly the keys its current work needs
and no others, and a stopped or repurposed robot's access ends with
its job. Any design that puts a key at rest on a phone, a robot, or
an agent box is outside this plan.

**The production precedent is the Live Window house-test seat**
(2026-12-26): a key minted for the test seat → scoped read-only access
(the ride and its fences, nothing else) → single-active enforcement →
revoked at the end of the ride, with the served legs proven in
production (mint, scoped read, single-active, revoke — legs 3–6 PASS).
HoloKey's temporary credentials generalize that shape from one seat to
every borrower.

The OAuth audit of the same week is the model's negative exhibit: the
gaps it confirmed (revocation that did not write through to the durable
store, grants checked against memory only) are exactly what property 4
forbids. Any credential mechanism adopted under this plan is measured
against those gaps by name.

## 5. What HoloKey must never do

Carried from the inventory, unchanged:

- Never print, log, or return a value to anything but the path that
  asked for it by pointer.
- Never hold a value in a record, issue, doc, or chat — pointers only.
- Never become a second copy: when a key moves into HoloKey, the env
  or file copy is deleted.
- Never let the bootstrap secret multiply: one KEK per store-tier
  instance, rotated by re-wrapping, never by re-issuing every secret.
- The device tier never exports key material.

## 6. The first customer: the HoloCI mesh

Under Joseph's one-key-per-machine ruling (2026-12-26), each mesh
node's key is an entry in this vault (owner = the node, name = its
key), and mesh records hold only the pointer. A node's claim-time draw
is a temporary credential under §4: named for that node, scoped to the
claim it is working, expiring with the claim's lease, revoked when the
claim closes. The mesh does not design its own key handling; it is the
door's first borrower, and its enrollment flow is where the door's
remote-draw path gets built and proven.

## 7. Open questions — carried, not blockers

Named here so they are decided deliberately, in the open, when their
step arrives. None of them blocks steps 1–3.

- **Master-key recovery if the Jetson dies.** The store tier's KEK and
  the device tier's TPM both die with the machine as things stand.
  Joseph's recovery path (keys are his gate) is owed before the vault
  is the *only* home of anything the house cannot re-issue. The Jetson
  backup's role in recovery is part of the same question. First real
  material, from the production framing (§3): **vaults can stand
  behind each other** — a house unit and a car, as vaults of the same
  class, can hold recovery shares for one another, so one vault's
  death is survivable from its peer without any key ever existing
  outside a hardware root. The share scheme (how many peers, what
  threshold) is the open part; the direction is settled by the
  framing.
- **Whether outsiders ever borrow.** Riders' agents and other families
  drawing through the door is not ruled in or out by the spine ruling;
  the house-only default stands until Joseph rules otherwise.
- **Audit cadence.** The store already records `last_used_at`; the
  cadence and form of the unused-key and borrower reports are a house
  decision owed at step 2.
- **The car vault's emergency burn (§3).** Three design questions,
  owed before any car vault ships, none blocking the house vault:
  (1) *Burn authority* — the owner's order; the vault itself on
  tamper evidence; a kill signal from a peer vault: which of these,
  and in what combination. (2) *The false-trigger guard* — an
  accident is not an attack: crash forces alone never burn; the
  trigger set must distinguish theft and tamper from a fender-bender,
  because the act cannot be undone. (3) *Recovery after a burn* —
  settled in direction by §3 (a peer vault re-seeds a replacement);
  the re-seed ceremony itself — what the owner proves, what the peer
  checks — is the open design work.

## 8. First steps (in order)

1. **This plan, filed** — the tiers and the door named in the repo, so
   the mesh design and future work cite one document.
2. **Names-only inventory of the device tier** — holokeyd's owners and
   key names through its admin socket, counts only, no values; and the
   borrower/audit report shape from the store tier's `last_used_at`.
3. **The remote-draw path** — a node off the Jetson drawing through the
   door under §4, designed against the mesh enrollment flow (its first
   customer), with revocation proven durable against the OAuth audit's
   named gaps before any node relies on it.
4. **Systems verification** — which secrets the live HoloMesh service
   resolves from the vault today vs plain env (Systems Ops' surface),
   so the grandfathered exception in §3 is enumerated, not assumed.

No build is commissioned by this plan beyond step 1. Steps 2–4 arrive
as their own commissions under the spine ruling.

— HoloScript & Estate desk · Harbor (Muse)
