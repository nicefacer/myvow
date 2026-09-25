# Scripture corpus provenance

`web-protestant.txt.gz` is the verse text that `ScriptureVerse` is seeded from,
and that the scripture-integrity guardrail verifies model citations against.
It is committed rather than downloaded so the seed is deterministic,
reproducible, and offline — CI never depends on a third-party host staying up.

## Translation

**The World English Bible (WEB), 2020 stable text edition.**

## Retrieval

| | |
| --- | --- |
| Retrieved | 2026-09-05 |
| Upstream | `https://ebible.org/Scriptures/eng-web_vpl.zip` |
| Upstream SHA-256 | `2dee3ce71cd1e459bbad81c0195f0121690f5364c4b391c64282018106d60f53` |
| Upstream size | 5,343,520 bytes |
| Member extracted | `eng-web_vpl.txt` (38,058 verses, includes Apocrypha) |

## Derivation

The committed file is the upstream `eng-web_vpl.txt` filtered to the 66-book
Protestant canon and gzipped. **The verse text itself is byte-for-byte
unaltered** — only whole non-canonical books were removed. This matters
legally: see the trademark note below.

| | |
| --- | --- |
| Verses | 31,103 |
| Books | 66 |
| Raw | 4,316,939 bytes |
| Committed (gzip -9) | 1,291,461 bytes |
| SHA-256 | `b84d223aa6fd5dd242d7ec4b625f67351809743904d70b978b14c8a8b73a9465` |

To reproduce:

```bash
curl -O https://ebible.org/Scriptures/eng-web_vpl.zip
unzip eng-web_vpl.zip eng-web_vpl.txt
# filter to the 66 codes listed in src/lib/scripture/books.ts, then:
gzip -9 -c web-protestant.txt > web-protestant.txt.gz
```

## Format

One verse per line: `BOOKCODE C:V text`

```
EPH 5:25 Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,
```

Book codes are **eBible's own**, and several differ from standard USFM —
`JOH` not `JHN`, `MAR` not `MRK`, `PHI` not `PHP`, `SOL` not `SNG`, `JOE` not
`JOL`. `src/lib/scripture/books.ts` maps them explicitly. Assuming standard
USFM would silently drop about a dozen books, and every citation to them would
then fail verification — a guardrail that looks healthy while quietly refusing
to cite the Gospel of John.

## License

The World English Bible is in the **Public Domain**. Quoting the upstream
statement:

> The World English Bible is in the Public Domain. That means that it is not
> copyrighted. However, "World English Bible" is a Trademark of eBible.org.
>
> You may copy, publish, proclaim, distribute, redistribute, sell, give away,
> quote, memorize, read publicly, broadcast, transmit, share, back up, post on
> the Internet, print, reproduce, preach, teach from, and use the World English
> Bible as much as you want, and others may also do so. All we ask is that if
> you CHANGE the actual text of the World English Bible in any way, you not
> call the result the World English Bible any more.

**The trademark condition is met**: the verse text is stored verbatim. Nothing
in this system rewrites, paraphrases, or normalises the stored text — the
guardrail's whole purpose is that quoted scripture matches this corpus exactly.
If that ever changes, the attribution must change with it, to something like
"adapted from the World English Bible (public domain)".

## Why not NIV, ESV, NASB or NKJV

All four are copyrighted, and commercial quotation at scale requires licenses
from Biblica, Crossway, the Lockman Foundation and Thomas Nelson respectively.
Licensing them is planned for v2. `ScriptureVerse.licenseNote` is per-row, so a
licensed translation can be seeded alongside WEB without a migration.

Note that WEB renders the divine name as "Yahweh" through the Old Testament
where most English translations use "the LORD". This was weighed and accepted
for the MVP: it requires no disclaimer and no altered text.
