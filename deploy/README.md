# Putting Strata live

`check` builds and tests. `Image` packs a passed run of `main` into one image and tries it with an empty database. Going live is one command on the server:

    /opt/stacks/strata-staging/release.sh <commit>     # first here
    /opt/stacks/strata/release.sh <commit>             # then here

`release.sh` saves the database, starts the new version, waits until it is healthy, asks it a few questions (`smoke.sh`) and goes back to the version before if anything fails. Database changes only ever add, so the version before still works.

- Each copy lies in its own folder with `compose.yml`, the scripts and `.env` (see the top of `compose.yml`). `.env` is made on the server and never leaves it.
- The database is a database of its own in the server's shared PostgreSQL 17. The server saves all databases every night, keeps 7 days there and 14 days elsewhere.
- `restore-test.sh` restores the newest copy into a database of its own, compares the counts and removes it again. Run it after each change to the backups and once a month.
- The first administrator: `docker exec strata-web strata-server role someone@example.org admin`
