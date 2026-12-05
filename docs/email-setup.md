# Email setup for hosted instances

Notifications are sent from the sending domain in `deploy/email/config.json`. SPF, DKIM and DMARC
must all be in place, or receivers may reject or mark the mail as spam.

## Records

| Record | Name | Must say |
|---|---|---|
| SPF | the domain | `v=spf1` and end in `-all` or `~all` |
| DKIM | `<selector>._domainkey.<domain>` | `v=DKIM1` with the public key |
| DMARC | `_dmarc.<domain>` | `p=quarantine` or `p=reject` |

`check-dns.mjs` runs weekly and reports anything missing or not enforcing.

## Bounce alerts

`bounce.mjs` raises an alert when more than 5% of a window's notifications bounce.

## Inbox checks

Not automated. Once a release, send a test notification to a seeded account at each of the main mail
providers and confirm it lands in the inbox, not spam. Record the result in the release notes.
