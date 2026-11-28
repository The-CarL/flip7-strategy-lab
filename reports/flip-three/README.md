# When to give yourself Flip Three

**Pass by default. Consider taking it when a player who has already banked at least 200 would beat your current score.** In that situation, taking it improved simulated match win rate by **2.53 percentage points** in the primary cases and **1.99 points** in confirmation. You bust more often, but you get three immediate chances to improve your score. The player who has banked is already out of the round and cannot be targeted.

## What changed when we replayed the decision

A positive number favors taking Flip Three yourself. Intervals are paired 95% intervals in percentage points. The two sets include 19,498 and 19,579 positions from 16,000 source matches.

| Your situation | Primary | Confirmation |
|---|---:|---:|
| Trailing a banked score of at least 200 | **+2.53 [0.79, 4.28]** | **+1.99 [0.46, 3.52]** |
| Zero numbers or one low number, no Second Chance | −0.39 [−0.75, −0.03] | +0.24 [−0.11, 0.60] |
| One number of 8 or higher, no Second Chance | −0.46 [−0.93, 0.00] | −0.58 [−1.04, −0.13] |
| Two or three numbers, no Second Chance | −2.11 [−2.51, −1.71] | −2.42 [−2.82, −2.02] |
| Four or five numbers, no Second Chance | −7.74 [−9.28, −6.21] | −5.12 [−6.37, −3.86] |
| Two or three numbers with Second Chance | +0.23 [−0.72, 1.17] | +0.25 [−0.77, 1.26] |

With four or five unprotected numbers, taking Flip Three lifted the actor's chance of completing seven and lowered their match win rate. About **68%** of those rounds ended in a bust for the actor after self-targeting, compared with **12%** and **21%** after passing. The six-card situations were uncommon and gave mixed results, including when the only other active player had six. Second Chance alone gave close results in several groups, so it is a weak reason to self-target by itself. The banked-score finding came from **194 and 176** decisions. [Situation counts, bust rates and Flip 7 rates](results.json)

## Full matches

The four tournament panels ran **469,440 matches**. The table shows selected comparisons against the same base policy that passes whenever another target is available.

| Base policy and change | Four-player primary | Four-player confirmation |
|---|---:|---:|
| Watch the High Cards, always take | −0.56 [−2.34, 1.21] | −1.61 [−3.34, 0.12] |
| Watch the High Cards, use the hand-size rule | 0.00 [−1.32, 1.32] | +0.39 [−0.84, 1.62] |
| Count EV, always take | +0.43 [−1.41, 2.28] | −0.26 [−2.03, 1.51] |
| Count EV, use the risk estimate | +0.91 [−0.25, 2.08] | +1.35 [0.18, 2.51] |
| Round-trained tree, always take | −1.82 [−3.56, −0.09] | −0.82 [−2.57, 0.92] |
| Round-trained neural net, always take | +0.30 [−1.55, 2.16] | −1.09 [−2.89, 0.72] |

For Watch the High Cards at six players, always taking lost **2.52 points** [−4.57, −0.46]. The rule that takes early or with selected Second Chance hands was unconvincing in the whole-match panels. The counted risk estimate showed a positive trend for Count EV. The banked-score result measures that particular decision. The whole-match risk variant also changes choices in other situations. [All 17 policies and their variants](results.json)

## How the algorithms differ

Every base policy supports all four suffixes. When a variant passes, it uses the base policy to select among the other active players. When self is the only legal target, all four variants take the cards.

| Suffix | Voluntary self-targeting rule |
|---|---|
| `-flip-self` | Take it every time. |
| `-flip-other` | Pass it every time. |
| `-flip-rule` | Take it with zero or one number card and no number 8 or higher. With Second Chance, also take it at zero to three numbers or at six. |
| `-flip-risk` | Prefer passing to an opponent ahead by at least 10 projected points with estimated bust risk of at least 65%. Otherwise use a 20% self-risk threshold on early hands or at six, and take it at six with Second Chance. When a banked score of at least 200 would beat you, raise the risk threshold to 45% and allow any hand size. |

The risk variant uses the public count of cards left to count three-card combinations, including duplicates among the new draws. A Second Chance already in hand can absorb one duplicate in the estimate. The game engine resolves new action cards and an early Flip 7 normally. [Preference logic](../../src/flip-three.ts)

## Experiment design

- **Full matches.** The four-player panels cover all 17 base policies, each with its native targeting and the four overrides. Three- and six-player panels check nine representative policies. Within a panel, we paired the same opponent lineups and shuffle seeds and rotated each focal policy through every seat. Each interval keeps the seat rotations from one seed together.
- **Matched decisions.** A separate study sampled optional Flip Three choices with no previously queued action. At each position, one branch assigned Flip Three to the actor. The other assigned it to the opponent selected by the counted targeting policy. The two branches shared the same sampled deck order and continuation policies in each of 12 worlds. The match continued to a sole winner, including when the initial action ended the round.
- **Confirmation.** The matched-decision sets came from distinct seeds and opponent mixes. We sampled at most one position per source match in each hand-size and Second Chance group. Situation intervals cluster by source match. Groups such as six number cards are uncommon and have wider intervals.

[Protocol](protocol.json) · [Full results and intervals](results.json) · [Seed blocks and paired decisions](seed-blocks.json.gz)

```sh
npm run flip-three-study -- --out work/flip-three
```
