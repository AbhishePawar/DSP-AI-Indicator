# NSE MCP Technical Discovery

Date: 2026-12-01

## Verified

- Both official NSE MCP servers reachable.
- Initialize HTTP 200 on both servers.
- Negotiated protocol: 2025-11-25.
- Initialized notification HTTP 202.
- Bhavcopy tools: 25.
- Capital market tools: 18.
- Total tools: 43.
- No credentials supplied.
- No financial tools invoked.
- No production provider activated.

## Priority capabilities

- cm_get_stock_quote
- cm_get_allstocks_status
- get_bulk_quote
- get_ltp_by_date
- get_stock_history
- get_corporate_actions
- nse_lookup_symbol
- cm_get_index_quote
- get_index_valuation
- get_index_history
- get_stock_vs_index

## Source governance

Official policy:
https://www.nseindia.com/nse-mcp

Commercial deployment is not authorized by public MCP access.

Keep source disabled for commercial use unless appropriate
permission and usage rights are established.

Historical prices may be unadjusted.
Corporate action reconciliation is mandatory before returns,
volatility and related financial calculations.

## Status

E06.04: Protocol and tool discovery complete.
Financial data response verification: pending.
Commercial eligibility: blocked pending authorization.
B02: remains open.

Upstox remains in silent standby.
