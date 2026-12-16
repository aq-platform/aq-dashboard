# Shared example acceptance fixture

This is the dashboard component of S3's trusted `example` v1.0.0 fixture, not an
installable server package. `contract.json` records the shared aq.plugin/1 wire
example. S3 owns the real plugin.toml, command contract, executable and child
protocol; use its delivered package for paired verification. Do not fabricate a
second child implementation here.

`dashboard/index.js` exports `register(host)` and consumes React and house
components exclusively from host API 1. It registers action `lookup` (Look up
reference), and nav page `lookup` (Example lookup). Each submission makes one
`ext.example.lookup` call and at most one same-key replay of an unknown. A nested
page reads `ctx.subpath` independently of the dialog. There are no vendors,
external requests or secrets.

The standard suite serves these bytes at `/aq/plugin-assets/example/index.js`
from a local HTTP listener; the app uses its actual dynamic import. Neighbor
packages and responses are explicitly simulated by that listener. Neither this
directory nor the HTTP listener is imported by production app code. For the paired
run, copy these dashboard bytes over the dashboard part of S3's **disposable**
package, retaining S3's manifest/contracts/executable. See
[paired verification](../../../docs/implementation/plugin-lookup-e1.md).
