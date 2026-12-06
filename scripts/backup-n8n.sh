#!/bin/sh
set -eu

if [ "$#" -ne 4 ] || [ "$3" != "--i-stopped-n8n" ] || [ "$4" != "--i-confirm-backup-destination-protected" ]; then
  echo "Usage: $0 <n8n-data-folder> <existing-protected-backup-folder> --i-stopped-n8n --i-confirm-backup-destination-protected" >&2
  echo "The final flag attests the destination is encrypted/protected; this script creates an unencrypted ZIP." >&2
  exit 2
fi
source_dir=$(cd "$1" && pwd -P)
backup_dir=$(cd "$2" && pwd -P)
if [ "$source_dir" = "$backup_dir" ]; then echo "Source and backup destination must be different folders." >&2; exit 2; fi
case "$backup_dir/" in "$source_dir/"*) echo "Backup destination must be outside the source folder." >&2; exit 2;; esac
case "$source_dir/" in "$backup_dir/"*) echo "Backup destination must not contain the source folder." >&2; exit 2;; esac
stamp=$(date +%Y%m%d-%H%M%S)
archive="$backup_dir/n8n-backup-$stamp.zip"
ditto -c -k --sequesterRsrc --keepParent "$source_dir" "$archive"
echo "Created unencrypted archive $archive. It contains n8n credentials and its encryption key; keep it only in the attested protected destination."
