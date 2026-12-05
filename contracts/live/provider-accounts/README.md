# human-provider-accounts-2 (server serialization)

`GET /api/human/provider-accounts` bodies produced by the AQ server's own `serde` serialization, not written by
hand. They pin the shape the server actually sends, including the shapes that broke dashboard 1f3c5c9f on
2026-12-05: a numeric `revision` (`u64`), `revision: null` for an absent configuration, and the optional
`login_state` / `rejection` objects of a login that needs a reload.

| File | Server call |
| --- | --- |
| `fixtures/empty.json` | `project(None, &[], 1_764_972_000_000)`: no configured accounts |
| `fixtures/seeded.json` | `project(Some(12), …)` over three synthetic credentials, then `mark_needs_reload` on one profile |

The values are the synthetic test credentials of `crates/aq-provider-quota/src/inventory.rs` (`openai`/`team`,
`anthropic`/`research`); they are not an installation's accounts. `source.json` records the server commit and the
SHA-256 of each file.

These fixtures feed the labelled fixture target of the release check (`tests/release/fixture-target.mjs`). See
[docs/release-preflight.md](../../../docs/release-preflight.md).

## Refresh

In an aq-server checkout at the commit to pin, add this test to the `tests` module of
`crates/aq-provider-quota/src/inventory.rs` (do not commit it there), run it, and copy the two files here:

```rust
#[test]
fn zz_dump_release_preflight_fixtures() {
    let out = std::env::var("AQ_FIXTURE_OUT").unwrap();
    let empty = project(None, &[], 1_764_972_000_000);
    let mut second = credential("openai", "team", true, true);
    second.profile.id = Text::new("second").unwrap();
    let mut seeded = project(
        Some(12),
        &[credential("openai", "team", true, true), second, credential("anthropic", "research", true, true)],
        1_764_972_000_000,
    );
    mark_needs_reload(&mut seeded, ("openai", "team"), ("profile@1", 1), ("invalid_grant", 1_764_971_000_000));
    std::fs::write(format!("{out}/empty.json"), serde_json::to_string_pretty(&empty).unwrap() + "\n").unwrap();
    std::fs::write(format!("{out}/seeded.json"), serde_json::to_string_pretty(&seeded).unwrap() + "\n").unwrap();
}
```

```sh
AQ_FIXTURE_OUT=/tmp/provider-accounts cargo test -p aq-provider-quota --lib zz_dump
```

Then update `source.json` (commit, date, digests).
