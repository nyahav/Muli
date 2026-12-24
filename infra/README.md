# Muli on a server

One Ubuntu 24.04 server runs everything: Postgres, the bot with its pages, and Caddy, which gets the https certificate.
Images are built on this computer and sent over SSH, so a 1 GB server is enough and it never needs the source code.

## In Oracle

1. The home region is Israel Central (Jerusalem). Free servers exist only in the home region.
2. Image: Ubuntu 24.04. Shape: `VM.Standard.A1.Flex` with 1 OCPU and 2 GB, or the free 1 GB `VM.Standard.E2.1.Micro`
   when Ampere is out of capacity. A small A1 is on purpose: Oracle may take back a server that uses under 20% of its
   processor, network and memory for a week. Memory counts only on A1, so the Micro is easier to lose. Keep a backup at home.
3. Subnet > Security List > Add Ingress Rules: source `0.0.0.0/0`, TCP, ports `80,443`.

## In `.env.local`

```
MULI_SERVER=ubuntu@<public address>
MULI_SERVER_KEY=C:/path/to/ssh-key.key
MULI_DOMAIN=
```

Without a domain, Muli uses the free name `<address with dashes>.sslip.io`.

## Moving

| Step | Command |
| --- | --- |
| Prepare the server | `npm run server setup` |
| Send this version and start it | `npm run server deploy` |
| Try with a copy of the data | `npm run server move-data -- --rehearsal` |
| The real move | Stop Muli here, then `npm run server move-data -- --replace` |
| Point WhatsApp at it | Meta > WhatsApp > Configuration > Callback URL: `https://<name>/api/wa/webhook`, same verify token |

Until the last step WhatsApp still talks to this computer, so nothing is lost if an earlier step fails.

## After that

`npm run server` followed by:

- `deploy`: sends a new version. `rollback` returns to the one before it. The database is not rolled back.
- `status`: what runs, newest prices and backup, memory and disk.
- `backup`: makes a backup and brings it to `data/server-backups`. The server also makes one every night and keeps 14,
  but those are lost if the server is.
- `logs`, `prices`.

On the server itself, `sudo muli restore backups/<file>` replaces the data. It checks the file first and backs up what is there.
Prices download at 07:00 and the backup runs at 03:30, Israel time. A missed run starts when the server is back.
