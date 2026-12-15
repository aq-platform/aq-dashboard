# Supervisor Inbox contract

Pinned server DTO, schema and published fixtures; provenance and hashes are in source.json.
GET /api/supervisors/{conversation_id}/inbox/{message_id}?offset returns a bounded body page. Both IDs come from the selected supervisor and Inbox record. Reads use same-origin owner authentication, never acknowledge mail, and carry no URLs to fetch.

Continue from body_next_offset, then next_offset, until null. Offsets count UTF-8 bytes. Omitting max_bytes uses the published server default (16384 bytes); no dashboard limit is hardcoded and no Inbox chunk-size Settings field is published. Delivery and acknowledgment are independent observations. Unknown or absent facts remain unavailable.

The two server fixtures cover complete and truncated messages and a final body page. Tests derive smaller pages, errors and missing-field cases from them; these variants are dashboard-authored and are not claimed as additional published fixtures.
