# Booking predictions in the browser

The [public module](../dashboard/src/model/index.ts) exports `features`, `facts`, `fromRow`, `load` and `explain`. The [40 examples](../dashboard/src/model/bookings.ts) are a file of their own, for tests and measurements. It has no server dependency. The dashboard can import it without starting a worker or fetching any trees.

```ts
import { explain, features, load } from './model'
import { bookings } from './model/bookings'

const original = bookings[0]
await load() // optional warm-up
const draft = { ...original.values, lead_time: 315 }
const { chance, base, contributions } = await explain(draft)
const labels = features.map(f => f.show(draft[f.id]))
```

Each example has a CSV line, hotel, frozen values and original `canceled` flag. The source file is sorted by outcome, so never show the CSV line before the outcome is known. Keep that flag with the historical record. An edit has no observed outcome. The worker snapshots edits and answers them in order. A failed download, or one that stays silent for 20 seconds, rejects the requests and the next call retries.

- Feature IDs match the model columns and the drawings. Even for IDs ending in `_encoded`, pass the **text** in `options`, such as `Non Refund`. Call `show` for display. The scorer does not clip to the numeric ranges. The page changes only `lead_time`.
- `fromRow` converts the original CSV fields into the 14 model inputs, including total guests, total nights and weekend share. `explain` also accepts the original fields directly. Missing children count as zero. Unknown or missing categories map to code zero, following the training code. A zero-night stay has zero weekend share.
- Both `chance` and `base` are probabilities. The latter is the sigmoid of the path-weighted baseline margin. Each contribution has a feature ID and a signed `logOdds`. Adding the 14 values to the logit of the base recovers the prediction margin up to floating-point rounding. The training intercept in the manifest is separate from the explanation baseline.
- `facts.calibration` uses the whole test set. Each interval includes its lower edge and excludes the upper edge, except that the last includes 1. Each has a count, number canceled, mean score and observed fraction. The accuracy decision is cancellation for a score above 0.5.

## The nights of the first page

[`scripts/export_nights.py`](../scripts/export_nights.py) draws from the 24,141 held-out bookings, with the risk the model gives each of them. The bookings and what became of them are real. The nights are not: each is a random draw, and the two hotels are mixed.

Everything here counts bookings, not people. A booking can be for several people and needs one room. The 20 bookings left outside on night 9 are for 41 people.

- **30 nights** of 220 bookings each, seed 20261228, in the order they are sold. The first six rounds of the page use four picked nights: 3 for the usual case, 9 and 8 because the model helps a lot, and 4 because it does worse. All others follow in their order. Nothing in a night is changed.
- **Averages** over 20,000 other nights, seed 7, for every number from 100 to 200 sold.

| For 100 rooms | Rooms dark | Bookings outside | Nights with somebody outside |
| --- | --- | --- | --- |
| 100 sold | 38.3 | 0 | none |
| Always 159 sold | 3.5 | 1.6 | 34% |
| Sold by the model | 3.9 | 0.6 | 19% |

The model sells for as long as no more than 98 bookings are expected to come, where a booking counts as one minus its risk. Always 159 is the number that brings 98 when nobody looks at who booked, since 61.7% of these bookings came. Night 9 gives 20 bookings outside with 159 sold and 4 with the model. Night 8 gives 10 and 1. Night 4 gives none and 5.

- **Other houses**: the same nights for 40 to 130 rooms. A small house swings more than a large one, so its numbers cannot be scaled from 100 rooms. *Your hotel* only repeats what was measured, always for a fixed number without the model. The file has the number of nights with somebody outside, not a rounded share, so that 2 in 20,000 does not turn into never.
- **Twins**: for each booking the page looks for the one with the other ending and the closest risk. For nearly all below 93% that is the same whole percent or the next one. Above that nobody in the held-out set came, and the page says so. 52 such rare cases from outside the 30 nights come along in the file.

The first hundred have a room each. Those sold on top of that get the rooms that stayed empty, in the order they booked. That rule, the faces, the bus and the other hotel are drawn, not recorded. The words that explain a booking come from the model's own contributions, see below. "No deposit" is left out of them: it seems to lower the risk only because of how the deposit label was made.

Run `python -m scripts.export_nights` after changing the model. CI runs it with `--check` and compares the files byte for byte. The page loads the first night with its code (3 KB compressed), and the other 29 (79 KB) while the first round plays.

## The 40 examples

The source is [Hotel booking demand datasets](https://doi.org/10.1016/j.dib.2018.11.126) by Nuno Antonio, Ana de Almeida and Luis Nunes (2019), © 2018 the authors, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), via [TidyTuesday](https://github.com/rfordatascience/tidytuesday/tree/master/data/2020/2020-02-11). The export selects rows and columns, labels the locations, combines nights and guests and adds statistics and predictions. CSV lines count the header as line 1, before any filtering.

Of 119,390 rows, 95,069 train the model and 24,141 are held out after excluding bookings with no guests. Identical inputs stay together under the existing grouped split. This retrospective test does not isolate future bookings or individual guests. Changes and waiting times may only be known later.

The [selection code](../scripts/export_browser.py) reserves two pairs and the largest errors in both directions.

| Lines | What to compare |
| --- | --- |
| 25,334 and 69,723 | Of the 14 inputs only lead time changes, from 15 to 315 days. The scores are 25.81% and 67.41%. Hotel and guest composition differ in the source. |
| 1,149 and 1,260 | Identical inputs score 43.36%. Only the first booking was canceled. |
| 27,468 and 4,784 | The 92.29% booking was kept. The 0.63% booking was canceled. |

For each outcome, the exporter fills the biggest shortfall against the held-out score distribution in ten bands. It draws uniformly without replacement within that band and outcome, with seed 42, then shuffles the remaining examples. The 40 examples have 15 cancellations (37.50% versus 38.34% held out) and a mean score of 37.97% (37.70% held out). Use the full test set for performance estimates.

**Reading the deposit label.** Across the original CSV, 14,494 of 14,587 records marked “Non Refund” were canceled. In the held-out set it was 3,178 of 3,193. [The authors’ Table 1](https://doi.org/10.1016/j.dib.2018.11.126) explains the label was inferred from transactions covering the full stay before arrival or cancellation. Groups and offline travel agencies or tour operators account for 14,178 of those 14,587 rows. These records cannot establish why someone canceled or how changing a policy would affect cancellation.

## Rebuild and verify

Use a separate Python 3.11 environment with [the benchmark versions](../scripts/requirements-browser.txt). From the repository root, after installing those requirements and running `bash scripts/download_datasets.sh --hotel-only`, one command exports an existing trusted directory created by `ChurnPredictor.save`.

```sh
python -m scripts.export_browser --model-path ./models/churn
```

Omit `--model-path` to fit the [published benchmark](../scripts/evaluate_model.py) from scratch. Use `--out DIR` to compare an export without replacing files. The [original run](https://github.com/PohTeyToe/SearchFlow/actions/runs/52133820167) recorded rounded metrics without a saved booster. Repeated fits in its environment produced the same booster digest, 0.8765 AUC and 0.8217 accuracy. A [save and reload check](https://github.com/PohTeyToe/SearchFlow/actions/runs/52137957722) produced byte-identical exports. No historical weight file exists in that run for a byte comparison.

The [manifest](../dashboard/src/model/data/manifest.json) gives ordered columns, category maps, scaler statistics, objective, intercept, package versions and SHA-256 digests. The gzip-compressed tree asset stores nodes in native index order, grouped by tree size. Each 12-byte record holds four unsigned bytes (feature, left child, right child, missing-goes-left) and two little-endian float32 values (split threshold or weighted leaf, Hessian cover). A left child of 255 marks a leaf. Scaling uses doubles with one float32 conversion. Traversal uses strict less-than and the saved missing direction.

The [engine](../dashboard/src/model/engine.ts) computes exact tree-path-dependent SHAP. It treats each leaf as a product of branch tests. For a hidden feature the factor is the product of its child-to-parent cover ratios. A revealed feature contributes a factor of one if all its tests match and zero otherwise. Repeated tests share one feature. For each path the worker caches the Shapley-weighted marginal differences over every subset of the at most six distinct features. It sums leaf contributions per tree, then adds the trees in float32 order. There is no sampling or fitted approximation.

The [parity job](../.github/workflows/ci.yml) rebuilds the files and checks them byte for byte. With dashboard dependencies installed, reproduce it from the root with the following commands.

```sh
python -m scripts.check_browser /tmp/bookings.jsonl
BOOKING_PARITY=/tmp/bookings.jsonl npm test --prefix dashboard -- src/model/parity.test.ts
```

Normal dashboard tests use a small committed reference. After intentionally updating the model, `--update` on the first command refreshes that sample. The full comparison uses all held-out rows, eight edits, each root threshold and its two float32 neighbors, every feature missing in turn and all features missing. It checks each scaled input and tree leaf, the raw margin, probability, all 14 signed contributions and the SHAP intercept against native predictions with exact `pred_contribs`.

Across 24,141 rows and 623 probes, the largest absolute differences were zero for scaled inputs, leaf IDs, margin and baseline, 2.98 × 10⁻⁸ for probability and 1.43 × 10⁻⁶ log-odds for contributions. The largest residual when adding the rounded contributions back to the baseline was 5.56 × 10⁻⁶ log-odds.

## Browser measurement

Run `node scripts/measure-model.mjs` from the dashboard in a disposable environment with its dependencies, Chrome and `playwright-core` installed. The script builds a temporary production entry, verifies on-demand loading, a failed fetch and retry, then checks ordered rapid edits. It times 300 sequential edits at each viewport. The foreground calculation is also measured separately because page CPU throttling can spare worker threads. This is browser emulation on a hosted Linux runner, without physical phone or cellular network measurements.

In the [production bundle run](https://github.com/PohTeyToe/SearchFlow/actions/runs/52138889108), the entry and examples used 3,676 gzip bytes. The worker and compressed trees added 2,476 and 130,536 bytes on demand (136,688 total). Chrome 159 took 0.6 ms at the 95th percentile for a desktop worker round trip. At 390 × 844 with 6× CPU throttling the worker round trip was 1.6 ms at the 95th percentile and 6.1 ms at most. The separately throttled foreground calculation took 3.8 ms at the 95th percentile and 14.4 ms at most. Initial loading and table construction are separate from these edit times.
