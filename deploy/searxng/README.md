# SearXNG — ChatRestore's web search

ChatRestore searches the web by default (`src/lib/chatrestore/web-search.ts`).
It does so through SearXNG, an open-source metasearch engine we host ourselves:
no API key, no subscription, no per-query fee.

## Run it

```bash
SEARXNG_SECRET=$(openssl rand -hex 32) docker compose -f deploy/searxng/docker-compose.yml up -d
```

Then give the app:

```
SEARXNG_URL=http://localhost:8888
```

Search is on whenever `SEARXNG_URL` is set. `CHATRESTORE_WEB_SEARCH=off`
switches it off without removing the URL.

Check it answers JSON (a 403 means `json` is missing from `search.formats`):

```bash
curl "http://localhost:8888/search?q=marriage+retreat&format=json" | head -c 300
```

## What leaves the server

SearXNG forwards each query to public search engines and merges their
results. Those engines see the query and this server's IP address — never the
member's message. The query is written for the purpose by a planning step that
is told to leave out names, places, dates and the member's story, and it is
scrubbed again before it is sent (`scrubQuery`).

## Keep it private

- Bind it to loopback only, as the compose file does. It has no
  authentication, and an instance open to the internet becomes a free relay
  whose IP the engines will block.
- If the app runs on another host, put SearXNG on the private network and
  point `SEARXNG_URL` at that address, not at a public one.
- Pin the image tag once tested; `latest` moves.
