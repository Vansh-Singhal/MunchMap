#!/bin/sh
# Restores a backup into empty databases. Stop the services first.
set -eu

file="/backups/$(basename "${1:-missing}")"
if [ ! -f "$file" ]; then
  echo "Usage: docker compose run --rm restore <file>. Available backups:"
  ls /backups
  exit 1
fi

uri="mongodb://admin:$MONGO_ROOT_PASSWORD@mongo-db:27017/?authSource=admin"
databases="userdb vendordb menudb orderdb paymentdb notificationdb"
stored=$(mongosh "$uri" --quiet --eval "
  let stored = 0;
  for (const name of '$databases'.split(' ')) {
    const database = db.getSiblingDB(name);
    for (const collection of database.getCollectionNames()) stored += database.getCollection(collection).countDocuments({});
  }
  print(stored);")
if [ "$stored" != "0" ]; then
  echo "Refused: the databases already hold $stored documents. Restore into an empty MongoDB volume."
  exit 1
fi

set --
for database in $databases; do set -- "$@" --nsInclude "$database.*"; done
mongorestore --quiet --gzip --archive="$file" --uri "$uri" "$@"
echo "Restored $(basename "$file")"
