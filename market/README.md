# Custom DSH plugin index

`index.json` is a format-1 DeepSeek Harness plugin index for this plugin. It uses a
commit-pinned **git** source because the DSH plugin package is not on npm yet.

## Use it in DSH

1. Open **Plugins** and turn on **Custom plugin indexes** under Experimental plugins.
2. Open the **Discover** tab → **Add index source**.
3. Paste the jsDelivr URL of the index file on the `main` branch:

   ```text
   https://cdn.jsdelivr.net/gh/zexuanl070-del/dsh-intent-interpreter@main/market/index.json
   ```

   GitHub raw is an alternative if jsDelivr is unreachable:
   `https://raw.githubusercontent.com/zexuanl070-del/dsh-intent-interpreter/main/market/index.json`

4. Install **Intent Interpreter** from the list. DSH will install the exact commit
   recorded in the index (`git+https://github.com/...git#<commit>`), and check the
   declared `engines.dsh` range (`^0.4.0-rc.1`).

The index is validated with `@deepseek-ai/dsh-plugin-market-index` (`parseMarketIndex`).
The jsDelivr URL above was checked to return HTTP 200 with no redirects.
The install point for this entry is the v0.5.0 commit
(`1b22947571e0c8a3177014043fa7f638605a6e88`). This route installs from GitHub
source; no npm package is required for the DSH plugin itself.

The universal CLI package (`intent-interpreter-universal`) is a separate Node tool
for other AI CLIs and is not part of this DSH index.
