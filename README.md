# Flip 7 Strategy Lab

A reproducible Flip 7 strategy lab for benchmarking tabletop rules, card counting, and machine learning in full-match tournaments.

**At the table, try Watch the High Cards.** Hit while you have a Second Chance. Otherwise, stay at five number cards, or at three or more if at least two are 8 or higher. It led the three tabletop rules in the primary and independent confirmation panels. [Printable rules and score sheet](docs/tabletop.pdf) · [Text version](docs/tabletop.md)

**In the lab, the card counter led every panel in the main study.** Card counting improved win rate over the same scoring logic using baseline card frequencies. The tree and neural net performed better when trained on round points than when trained on match wins. [Results and experiment design](reports/README.md)

## Browser app

Choose a strategy to follow and assign a strategy to each of 2–17 opponents in the [browser lab](https://flip7.carloperottino.com/). Watch the resulting bot match, step through its replay, or open the paired tournament to compare two strategies across many deals. Use the [table coach](https://flip7.carloperottino.com/coach.html) during a physical game and the [strategy blog](https://flip7.carloperottino.com/blog.html) to read all 17 policies and the findings. The simulation worker loads the same engine and trained models as the command-line lab.

```sh
npm ci
npm run web:build
python3 -m http.server 4176 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:4176/`. The build is a static directory and uses no application server. [Hosting decision](docs/hosting.md) · [Engineering and release notes](ENGINEERING.md)

## Run the lab

Use Node 24 or later. The simulator, tournament runner, and exported models run with the Node standard library. Python is used to train new models.

```sh
npm ci
npm run check
npm test
npm run replay -- --agents bank-four,bank-30,watch-high,count-ev --seed 42 --out work/replay.json
npm run tournament -- --players 4 --agents bank-four,bank-30,watch-high,count-ev,mlp-round --blocks 128 --out work/tournament.json
```

The tournament rotates each focal policy through every seat against the same opponent lineup on every seed. Use `--opponents` to supply a comma-separated list of one fewer policy than the number of players. Replays include every draw, action assignment and round total. A replay with the same agents, dealer, model weights and seed will produce the same trace.

## Strategies

| Policy | How it plays |
|---|---|
| `random` | Chooses uniformly among legal options. |
| `always-stay`, `always-hit` | Banks at the first opportunity or keeps drawing at every opportunity. |
| `bank-four`, `bank-30`, `watch-high` | Three [tabletop rules](docs/tabletop.md) based on your current hand. |
| `frequency-ev`, `count-ev` | Compare the value of drawing once with banking. One uses the published frequencies adjusted for its own cards. The other tracks publicly revealed cards and discards across rounds and reshuffles. |
| `count-targets` | Uses the same counted Hit/Stay rule and adds separate targeting logic that considers opponents' scores, Flip 7 threats, and an estimate of forced-draw bust risk. |
| `tree-round`, `tree-match`, `mlp-round`, `mlp-match` | Rank legal choices using a trained decision tree or neural network. The suffix denotes the training target. These policies use the shared targeting rule by default. Add `-targets` to use the model for targeting too. |

## Flip Three targeting

Append a suffix to any strategy ID to change its voluntary Flip Three choice. The strategy still makes its usual Hit/Stay decisions and handles the other action cards as before.

| Suffix | When it takes Flip Three itself |
|---|---|
| `-flip-self` | Whenever it can. |
| `-flip-other` | Only when it is the last active player. |
| `-flip-rule` | On zero or one number card with none 8 or higher, or with Second Chance and either zero to three numbers or exactly six. |
| `-flip-risk` | Uses the remaining deck mix, live opponents, and match score to decide whether three forced draws are worth the risk. |

```sh
npm run tournament -- --agents watch-high-flip-self,watch-high-flip-other,watch-high-flip-rule --blocks 128 --out work/flip-three-comparison.json
npm run flip-three-study -- --out work/flip-three
```

The study compares these variants in full matches and tests the same voluntary decision both ways on matched deals. [Flip Three results](reports/flip-three/README.md)

## Reproduce the experiments

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
npm run generate
python scripts/train.py
npm run study -- --out work/study
npm run study -- --protocol reports/targeting/protocol.json --out work/targeting
```

The main [protocol](reports/protocol.json) and [targeting follow-up protocol](reports/targeting/protocol.json) record the seed windows, opponent lineups, policy IDs and paired contrasts. [Model weights](models/trained.json) include Python inference fixtures checked by the TypeScript tests. [Training metrics](reports/training.json) include the source dataset hash, split sizes and held-out prediction metrics. The reports include both summaries and compressed per-seed results.

## Rules modeled

The simulator models one deck and 3–18 seats. It retains busted cards on the table until the round ends, carries the deck forward between rounds, and resolves assigned actions in order. On an opening deal, players affected by an earlier action may already have cards or be out when the dealer reaches them. If both piles are empty on an attempted draw, the simulator scores the round as it stands. The published experiments use 3, 4 and 6 seats. [Ruleset 3.1](https://cdn.svc.asmodee.net/production-asmodeeca/uploads/2025/12/FLIP_7-RULES.pdf) · [Publisher FAQ](https://theop.games/pages/flip-7-faqs) · [Chained-action rulings](https://boardgamegeek.com/thread/3688197/action-card-stacks)
