# Kyoob round 7, item 15: QoL releases (Product + User tester)

Source: /tmp/qol/findings.md (18 findings + 7 known items). Rules from design-r7 §0 apply: one release = one change, `npm test` + browser run pass, phone budget, Click/Tap wording.
**No release below changes an economy number** (prices, rewards, gem sources, scaleQ, buffs). The balance bot already claims every 5 s / 10 min, picks rewards explicitly and buys tools and crew one by one, so none of these move the balance band. Anything that would is flagged ⚠.

## Design calls

**(a) Claim all (finding 1): yes, it ships first.** One button at the top of Discovery > Achievements: "Claim all · 💎N". It claims in list order through `S.claimAchievement` (same gems, same level-ups, one summary toast "+💎N · K claimed"). **Pacing: no change.** The bot already models a player who claims at once (every 5 s present, every 10 min away), so the band was tuned with instant claiming; Claim all only lets real players match it. The dock badge then clears for real.

**(b) World-end default (finding 2): the convert reward is never pre-selected.** The default is the first free card (keepsake/unlock, left to right after convert); "Take and go" takes that. Trading shards takes an explicit tap on the convert card. No number changes: the reward deck and the convert rate stay. The bot already chooses explicitly (`chooseReward`), so balance does not move.

## Release order (one change each)

| # | Release | Finding | Acceptance (one line) |
| --- | --- | --- | --- |
| Q1 | Claim all button | 1 | browser: 45 unclaimed → one tap → 0 Claim buttons, gems += sum of rewards, badge hidden; node: gems equal to claiming one by one. |
| Q2 | World-end default = first free card | 2 | browser: open modal, tap "Take and go" at once → shards unchanged, the free reward is granted. |
| Q3 | Sheets open scrolled to top | 7 | browser: scroll Settings to bottom, open Crew → Crew `scrollTop === 0`. |
| Q4 | Notices: group same kind ("3 chests waiting") and sit below sheets and the world-end modal | 3 | browser: 4 chest notices + open Discovery → 1 grouped card, none overlaps the sheet header or the modal (bounding boxes). |
| Q5 | Tools: "Claim 💎N in Discovery" when unclaimed gems cover the missing gems | 5 | browser: fresh run, 2 gems, 9 unclaimed → Tools row shows the hint; tap opens Discovery > Achievements. |
| Q6 | Tools: hide the block line when `cost.blocks === 0` | 6 | browser: fresh run Tools shows no "/ 0" and no block part on the button. |
| Q7 | Desktop says "Click" everywhere (place bar, chest, cave, Blocks tab, New run, Bring toast) | known | browser desktop: no visible text matches /\bTap\b/i; phone: no /\bClick\b/i. |
| Q8 | Pick icon redrawn (no "?"/"7" read); achievements use the block's own icon | known | screenshot pair at 40 px and 24 px; tester reads it as a pick. |
| Q9 | Touch targets ≥ 44 px on the phone (notice ×, sheet ✕, tabs, Claim/Unlock, modal buttons, chips) | 8 | browser phone: every interactive element's box ≥ 44×44 (hit area, may be padding). |
| Q10 | Tool upgrade feedback: toast "Stoan Pick · ×1.4 → ×1.8" on the `tool` event | 13 | browser: buy tier → toast with both multipliers within 300 ms. |
| Q11 | Upgrade max button per tool (buys tiers one by one while gems and blocks allow) | 9 | node: result equals repeated `buyTool`; browser: one tap → tool at the highest affordable tier. |
| Q12 | Arrival toast batching: banner first and alone 1.8 s, then one "Arrived: N achievements, M chests" card | 14 | browser: next world → ≤ 2 toasts visible in the first 3 s. |
| Q13 | Welcome back summary first; achievement toasts it covers are not shown | 16 | browser desktop catchUp 10800 → the first toast is Welcome back, no separate achievement toasts. |
| Q14 | Progress under 1%: two decimals plus a near goal ("next crew type at …" or the next tool) | 4 | browser: fresh run, 40 taps → dock shows a non-zero value. |
| Q15 | "End of Time" → "Planet dug" in text (bar, Next bubble, Settings card) | 17 | browser: no visible "End of Time"; Next bubble reads "Opens at 90% dug · now X%". |
| Q16 | New-world banner in title case ("World 6 · Nethr") | known | DOM: banner text is not upper-case-transformed. |
| Q17 | Companion verbs: "Found" → "Unlock 💎N" → "Place" (deploy is free since B1) | known | browser: card states read Found/Unlock/Place, no gem price on Place. |
| Q18 | Crew: disabled price says "Need X more"; subtitle fits 2 lines | 18 | browser phone: unaffordable row shows "Need"; every row subtitle ≤ 2 lines. |
| Q19 | Level-up toast names what the level gives | 15 | browser: level up → toast text includes the unlocked thing or "+N% …". |
| Q20 | One version number (package.json is the source; Settings and CHANGELOG read it) | known | node: Settings label === package.json version === CHANGELOG top entry. |
| Q21 | Discovery tabs: 4 tabs fit (short labels or icon + label) | 11 | browser phone: no tab label overlaps its neighbor or badge. |

**Q15 note:** Owner named the bar End of Time (owner-requests.md:14); only the bubble text changes.

## Deferred
- **Text size A++ for all text (12):** M effort, touches most CSS rules; one release in round 8 with a screenshot pass. Accessibility, so it is first in round 8.
- **Place ×5 / ×10 and price on the place bar (10):** M effort and the placement flow is still changing (B1 companions, gathering). Round 8, after B1 settles. ⚠ Must use the same per-unit price ladder (`costGrowth 1.40`); no bulk discount.
- **Notch / home bar on a real device:** simulated insets pass; check on a real iPhone at the next device session.

## Rejected
- **Keep tools across worlds to remove the per-world upgrade taps (root of 9):** ⚠ economy change (the E2 ladder and the block wallet assume a reset each world). Q11 "Upgrade max" removes the taps without changing numbers.
- **Auto-claim achievements without a tap:** removes the gem moment; Claim all is enough.
- **Default to the convert card with a confirm dialog:** adds a dialog to the most common tap; Q2 is simpler.
