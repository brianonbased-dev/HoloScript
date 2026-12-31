# House price reader

Run your own Bitcoin and Ethereum price. The reader works both prices out
from public Uniswap v3 pools on Ethereum and Base, and a small page shows
them with HoloScript's labels and checks.

This is a pool price. It is not spot, and it is not any contract's
settlement. It is ungraded: no accuracy claim is made. Display only: no
trading, no advice.

## You need

- Python 3.11 or newer. Nothing else to install for the reader.
- Node 20 or newer for the page.
- Two node addresses you may use: one for Ethereum, one for Base. Your own
  nodes, or a provider whose terms you have read. **None ships here.** Keep
  an address private if it contains a key.

## See both prices

Start the reader, with your two addresses in place of the words:

```sh
OWN_TAPE_ETH_RPC="your Ethereum node address" \
OWN_TAPE_BASE_RPC="your Base node address" \
python3 reader.py
```

In a second window, in this folder:

```sh
npm install --no-save @holoscript/core
node show-prices.mjs http://127.0.0.1:8080
```

Open http://127.0.0.1:8090. Give the reader about a minute to find its pools.
You need a `@holoscript/core` release that includes `houseTapeDisplayBlock`;
8.9.0 and older do not have it.

With Docker instead of Python:

```sh
docker build -t house-price-reader .
docker run --rm -p 127.0.0.1:8080:8080 \
  -e OWN_TAPE_ETH_RPC -e OWN_TAPE_BASE_RPC house-price-reader
```

## When something is wrong

The page says UNKNOWN, why, and what to check. It never shows the last
number. It does this when the reader is off or stale, when its version is
not the one the display was built for, when the Ethereum and Base pools
disagree by more than 75 bp, or when there are too few pools.

If the reader stops at once, it says which address is missing or refused.
Kalshi, Coinbase, Deribit and OKX addresses are refused.

## Good to know

- The reader asks each node often: Base for a new block twice a second,
  Ethereum once a second. A busy or limited node slows it down, and the
  reader backs off when told to. Watch your provider's limits.
- It answers on this computer only. `OWN_TAPE_HOST` changes that. Your
  provider's terms may not allow offering the numbers to others as a feed.
- It writes no files. Set `OWN_TAPE_DATA_DIR` to a folder to keep a row per
  second for each price; the files grow every day and nothing deletes them.
- All settings are listed at the top of `reader.py`.

## Tests

```sh
pip install pytest
python -m pytest
```

## License

The reader is under the Apache License 2.0, not the MIT license the rest of
this repository uses: see `LICENSE` in this folder. It was ported from
fifteen-minute-ride, and each ported file says what was changed. The page
(`show-prices.mjs`), `test_public.py` and this README were written for
HoloScript and are MIT.
