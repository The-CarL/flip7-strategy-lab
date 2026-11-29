# Flip 7 strategy benchmark

**Watch the High Cards led the three tabletop rules.** It won 27.91% of matches in the primary four-player panel and 29.26% in confirmation. Its lead over Bank at 30 was 5.81 percentage points in the primary panel (paired 95% interval 4.16 to 7.46) and 4.98 points in confirmation (3.08 to 6.88). [Printable tabletop rules and score sheet](../docs/tabletop.pdf)

**Tracking the deck helped.** With the same one-draw scoring formula and the same targeting rule, the counter improved on the baseline frequencies by 1.73 points (0.32 to 3.15) and 2.28 points (0.64 to 3.92) in the two four-player panels. The counter with custom targeting had the highest observed win rate in all four main panels. Its improvement over the counter with shared targeting was 1.32 points in the primary panel and 0.16 in confirmation. [Main results by policy and opponent](results.json)

**Round points were the better training target in this experiment.** The round-trained neural net beat the match-trained version by 6.98 and 8.20 points in the two four-player panels. The same pattern held for the decision tree. In a fresh targeting follow-up, the round-trained models finished close to the tabletop rule. [Training metrics](training.json) · [Targeting results](targeting/results.json)

The separate Flip Three study tests self-targeting across all 17 base policies and replays individual decisions both ways. [Flip Three targeting study](flip-three/README.md)

## Main league

Entries give the focal policy's match win rate against each panel's fixed mix of opponents. The four columns contain 61,440, 46,080, 17,280, and 34,560 complete matches respectively. All match ties were played through to a sole winner.

| Policy | Four players | Four-player confirmation | Three players | Six players |
|---|---:|---:|---:|---:|
| Count with custom targeting | 31.54% | 33.50% | 40.28% | 22.96% |
| Count | 30.22% | 33.33% | 39.24% | 22.53% |
| Baseline frequencies | 28.49% | 31.05% | 35.76% | 18.97% |
| Neural net, round points | 28.37% | 30.44% | 37.93% | 18.97% |
| Decision tree, round points | 27.93% | 29.88% | 38.45% | 18.36% |
| **Watch the High Cards** | **27.91%** | **29.26%** | **35.76%** | **19.36%** |
| Bank at 30 | 22.09% | 24.28% | 31.86% | 14.11% |
| Neural net, match wins with targeting | 21.90% | 23.83% | 27.17% | 16.67% |
| Neural net, match wins | 21.39% | 22.23% | 26.48% | 14.93% |
| Bank at Four | 20.70% | 22.66% | 28.82% | 13.89% |
| Decision tree, match wins with targeting | 20.56% | 21.45% | 27.69% | 14.50% |
| Decision tree, match wins | 20.46% | 20.28% | 25.87% | 14.97% |
| Always Hit | 8.20% | 7.36% | 9.64% | 5.51% |
| Random | 0.73% | 0.81% | 1.30% | 0.22% |
| Always Stay | 0.02% | 0.00% | 0.00% | 0.00% |

Watch the High Cards also busted less often than the other tabletop rules in the four-player primary panel. Its bust rate was 30.85% per round, compared with 38.60% for Bank at 30 and 40.78% for Bank at Four. It flipped seven in 1.10% of rounds. [Match wins, busts, Flip 7 rates and final scores](results.json)

## Round-trained targeting follow-up

After the main league, two new four-player panels tested whether letting the round-trained models assign action cards improved their play. These panels used 32,256 matches on fresh seeds. The shared rule uses the strategy's own stopping criterion for self-freezes and simple visible cues for opponent targets. The learned versions rank each legal target with the model.

| Paired comparison | Primary change in win rate | Confirmation change in win rate |
|---|---:|---:|
| Neural targeting over neural net with shared targeting | −0.26 pp [−2.19, 1.67] | +1.65 pp [−0.19, 3.49] |
| Tree targeting over tree with shared targeting | +0.35 pp [−1.47, 2.16] | +1.39 pp [−0.35, 3.12] |
| Round-trained neural net over Watch the High Cards | +0.09 pp [−2.00, 2.17] | +0.48 pp [−1.44, 2.40] |
| Round-trained decision tree over Watch the High Cards | −0.30 pp [−2.42, 1.81] | −0.48 pp [−2.47, 1.51] |

Neither learned targeting policy showed a repeatable advantage over its shared-targeting version. The two counted policies again took the top two places in each follow-up panel. [Follow-up protocol](targeting/protocol.json) · [Follow-up results and intervals](targeting/results.json)

## Experiment design

- **Tabletop selection.** The three fixed rules played 4,608 development matches. Watch the High Cards led with 34.90% win rate and became the nominee before the main panels ran. The hands-on comparison uses the printable sheet and remains open for human play. [Development results](results.json) · [Tabletop instructions](../docs/tabletop.md)
- **Counting.** Each version estimates the value of receiving one card and then banking. The baseline uses published frequencies adjusted for its own holdings. The counter derives the remaining mix from public draws and discards and updates it at reshuffles. The calculation values action cards at the current bank amount, so it approximates the follow-on effects of actions. The separate targeting rule uses an approximate forced-draw bust risk. [Policy implementation](../src/strategies.ts)
- **Training.** A mixed starter league supplied 8,914 decisions from 1,000 source matches. Each legal choice was tested in eight sampled deck orders, for 189,008 continuations. Choices at the same decision shared deck samples and continuation opponents. The tree and a two-hidden-layer ReLU network used the same 28 features and choices. The outcome labels were centered within each decision. Splits kept decisions from the same source match together and used 800 matches to train, 100 to validate, and 100 to test. [Training code](../scripts/train.py) · [Training metrics](training.json)
- **Match comparisons.** Each focal policy played every seat on each seed against the same opponent lineup. The four or six seating outcomes on a seed remain together when estimating uncertainty, as do the three outcomes in the three-player panel. Intervals compare paired seed-level outcomes and account for the fixed opponent lineups. Each panel uses its own seed range. Win percentages describe performance against those simulated opponents. [Main protocol](protocol.json) · [Main seed blocks](seed-blocks.json.gz) · [Follow-up seed blocks](targeting/seed-blocks.json.gz)

The two studies total **191,616 held-out matches** plus **4,608 development matches**. The training dataset, exported weights, reports, and seed blocks reproduced byte for byte on the benchmark machine.
